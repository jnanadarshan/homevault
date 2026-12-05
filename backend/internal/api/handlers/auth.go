package handlers

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/rs/zerolog/log"
	"golang.org/x/crypto/bcrypt"
	"golang.org/x/time/rate"
)

// Login for the web app and /api/v1. It is optional: nothing is required until
// the first account, an admin, is created. External apps keep using API keys.
// Roles are described in roles.go.
//
// Accounts and sessions live in <data>/config/auth.json rather than in
// the database, so restoring a backup never changes who can log in and backups
// never carry password hashes. Deleting the file and restarting turns login
// off again, which is the way back in after a forgotten password.

const (
	sessionCookie   = "hv_session"
	sessionLifetime = 30 * 24 * time.Hour
	maxSessions     = 200
	maxUsers        = 100

	minPasswordLen = 8
	maxPasswordLen = 72 // bcrypt ignores anything longer
	maxUsernameLen = 64

	bcryptCost = 11

	// ActorKey is the echo context key naming who made a request.
	ActorKey = "actor"
)

type account struct {
	ID           int64  `json:"id"`
	Username     string `json:"username"`
	Role         string `json:"role"`
	PasswordHash string `json:"password_hash"`
	CreatedAt    string `json:"created_at"`
}

type session struct {
	User    int64 `json:"user"`
	Expires int64 `json:"expires"` // Unix time
}

type authState struct {
	Users  []account `json:"users"`
	NextID int64     `json:"next_id"`
	// Sessions is keyed by the SHA-256 of the session token.
	Sessions map[string]session `json:"sessions"`
}

func (s *authState) find(id int64) *account {
	for i := range s.Users {
		if s.Users[i].ID == id {
			return &s.Users[i]
		}
	}
	return nil
}

func (s *authState) findName(username string) *account {
	for i := range s.Users {
		if strings.EqualFold(s.Users[i].Username, strings.TrimSpace(username)) {
			return &s.Users[i]
		}
	}
	return nil
}

func (s *authState) admins() (n int) {
	for _, u := range s.Users {
		if u.Role == RoleAdmin {
			n++
		}
	}
	return n
}

func (s *authState) add(username, role, hash string) account {
	s.NextID++
	u := account{ID: s.NextID, Username: username, Role: role, PasswordHash: hash, CreatedAt: time.Now().UTC().Format(time.RFC3339)}
	s.Users = append(s.Users, u)
	return u
}

// signOut ends the user's sessions, other than the one named by keep.
func (s *authState) signOut(user int64, keep string) {
	for k, session := range s.Sessions {
		if session.User == user && k != keep {
			delete(s.Sessions, k)
		}
	}
}

type AuthHandler struct {
	path string

	mu    sync.RWMutex
	state *authState // nil while login is off

	// guard serialises password checks, which also bounds the CPU they take,
	// and protects the failure limiters.
	guard    sync.Mutex
	failures map[string]*rate.Limiter
	global   *rate.Limiter

	// OnUserChange records changes to accounts in the change history. The
	// snapshots never include password hashes.
	OnUserChange func(actor, action string, id int64, before, after map[string]any)
}

func NewAuthHandler(dataPath string) *AuthHandler {
	h := &AuthHandler{
		path:     filepath.Join(dataPath, "config", "auth.json"),
		failures: map[string]*rate.Limiter{},
		global:   rate.NewLimiter(rate.Every(time.Second), 30),
	}
	data, err := os.ReadFile(h.path)
	if errors.Is(err, fs.ErrNotExist) {
		return h
	}
	var state authState
	if err == nil {
		err = json.Unmarshal(data, &state)
	}
	if err != nil || state.admins() == 0 {
		// Fail closed: a damaged file must not silently open the app.
		log.Error().Err(err).Str("file", h.path).
			Msg("Login file is unreadable; all logins are refused. Delete it and restart to turn login off")
		state = authState{}
	}
	if state.Sessions == nil {
		state.Sessions = map[string]session{}
	}
	h.state = &state
	return h
}

// save writes the state atomically. The caller holds h.mu.
func (h *AuthHandler) save(state *authState) error {
	if state == nil {
		if err := os.Remove(h.path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		return nil
	}
	data, err := json.Marshal(state)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(h.path), 0o755); err != nil {
		return err
	}
	tmp := h.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, h.path)
}

// update applies change to a copy of the state and keeps it only if it could
// be written to disk. change returns the new state, or nil to turn login off.
func (h *AuthHandler) update(change func(*authState) (*authState, error)) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	var current *authState
	if h.state != nil {
		c := *h.state
		c.Users = slices.Clone(h.state.Users)
		c.Sessions = map[string]session{}
		now := time.Now().Unix()
		for k, s := range h.state.Sessions {
			if s.Expires > now {
				c.Sessions[k] = s
			}
		}
		current = &c
	}
	next, err := change(current)
	if err != nil {
		return err
	}
	if err := h.save(next); err != nil {
		log.Error().Err(err).Msg("cannot save login settings")
		return echo.NewHTTPError(http.StatusInternalServerError, "cannot save login settings")
	}
	h.state = next
	return nil
}

// current reports whether login is on and, if the request carries a live
// session, a copy of the account it belongs to. The role is read afresh, so a
// change applies at once.
func (h *AuthHandler) current(c echo.Context) (enabled bool, user *account) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.state == nil {
		return false, nil
	}
	cookie, err := c.Cookie(sessionCookie)
	if err != nil || cookie.Value == "" {
		return true, nil
	}
	if s, ok := h.state.Sessions[hashAPIKey(cookie.Value)]; ok && time.Now().Unix() < s.Expires {
		if u := h.state.find(s.User); u != nil {
			found := *u
			return true, &found
		}
	}
	return true, nil
}

// sameOrigin rejects requests that another website made the browser send.
// Non-browser clients send neither header and are allowed.
func sameOrigin(r *http.Request) bool {
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" {
		return site == "same-origin" || site == "none"
	}
	// Browsers omit Sec-Fetch-Site over plain HTTP, but still send Origin.
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" {
		return false
	}
	host, _, _ := strings.Cut(r.Header.Get("X-Forwarded-Host"), ",")
	if host = strings.TrimSpace(host); host == "" {
		host = r.Host
	}
	return strings.EqualFold(u.Host, host)
}

func isReadMethod(method string) bool {
	return method == http.MethodGet || method == http.MethodHead || method == http.MethodOptions
}

// Require is middleware that refuses cross-site changes and, once login is on,
// admits only requests with a live session whose role allows them. The health check and the login routes
// stay open.
func (h *AuthHandler) Require(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		route := c.Path()
		if route == "/api/v1/health" || strings.HasPrefix(route, "/api/v1/auth/") {
			c.Set(ActorKey, "web")
			return next(c)
		}
		enabled, user := h.current(c)
		if enabled && user == nil {
			return echo.NewHTTPError(http.StatusUnauthorized, "login required")
		}
		// Also while login is off: otherwise any website the user visits could
		// make their browser change or replace the data.
		if !isReadMethod(c.Request().Method) && !sameOrigin(c.Request()) {
			return echo.NewHTTPError(http.StatusForbidden, "cross-site request refused")
		}
		if !enabled {
			c.Set(ActorKey, "web")
			return next(c)
		}
		if !roleAllows(user.Role, c.Request().Method, route) {
			return echo.NewHTTPError(http.StatusForbidden, "your role ("+user.Role+") does not allow this")
		}
		c.Set(ActorKey, "user: "+user.Username)
		c.Set(RoleKey, user.Role)
		// Shared caches must not hand one visitor's data to another.
		c.Response().Header().Set("Vary", "Cookie")
		return next(c)
	}
}

// Register adds the login routes under g (/api/v1).
func (h *AuthHandler) Register(g *echo.Group) {
	guard := func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			c.Response().Header().Set("Cache-Control", "no-store")
			if !isReadMethod(c.Request().Method) && !sameOrigin(c.Request()) {
				return echo.NewHTTPError(http.StatusForbidden, "cross-site request refused")
			}
			return next(c)
		}
	}
	g.GET("/auth/status", h.Status, guard)
	g.POST("/auth/setup", h.Setup, guard)
	g.POST("/auth/login", h.Login, guard)
	g.POST("/auth/logout", h.Logout, guard)
	g.PUT("/auth/credentials", h.ChangeCredentials, guard)
	g.POST("/auth/disable", h.Disable, guard)
	// Admin only: Require refuses other roles.
	g.GET("/users", h.ListUsers)
	g.POST("/users", h.CreateUser)
	g.PUT("/users/:id", h.UpdateUser)
	g.DELETE("/users/:id", h.DeleteUser)
}

type authStatus struct {
	Enabled       bool   `json:"enabled"`
	Authenticated bool   `json:"authenticated"`
	UserID        int64  `json:"user_id,omitempty"`
	Username      string `json:"username,omitempty"`
	// Role is "admin" while login is off, since everything is then allowed.
	Role string `json:"role,omitempty"`
}

func signedIn(u account) authStatus {
	return authStatus{Enabled: true, Authenticated: true, UserID: u.ID, Username: u.Username, Role: u.Role}
}

var loginOff = authStatus{Authenticated: true, Role: RoleAdmin}

// Status GET /auth/status
func (h *AuthHandler) Status(c echo.Context) error {
	enabled, user := h.current(c)
	switch {
	case !enabled:
		return c.JSON(http.StatusOK, loginOff)
	case user == nil:
		return c.JSON(http.StatusOK, authStatus{Enabled: true})
	}
	return c.JSON(http.StatusOK, signedIn(*user))
}

type loginRequest struct {
	Username        string `json:"username"`
	Password        string `json:"password"`
	CurrentPassword string `json:"current_password"`
	Role            string `json:"role"`
}

func validUsername(username string) (string, error) {
	username = strings.TrimSpace(username)
	if username == "" || len(username) > maxUsernameLen {
		return "", echo.NewHTTPError(http.StatusBadRequest, "username is required (max 64 characters)")
	}
	return username, nil
}

func hashPassword(password string) (string, error) {
	if len(password) < minPasswordLen || len(password) > maxPasswordLen {
		return "", echo.NewHTTPError(http.StatusBadRequest, "password must be 8 to 72 characters")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcryptCost)
	if err != nil {
		return "", echo.NewHTTPError(http.StatusInternalServerError, "cannot hash password")
	}
	return string(hash), nil
}

func errNameTaken() error {
	return echo.NewHTTPError(http.StatusConflict, "that username is already taken")
}

// newSession adds a session for user to state and returns its token.
func newSession(state *authState, user int64) (string, error) {
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return "", err
	}
	token := base64.RawURLEncoding.EncodeToString(secret)
	// Drop the sessions closest to expiry once there are too many.
	for len(state.Sessions) >= maxSessions {
		oldest, when := "", int64(0)
		for k, s := range state.Sessions {
			if oldest == "" || s.Expires < when {
				oldest, when = k, s.Expires
			}
		}
		delete(state.Sessions, oldest)
	}
	state.Sessions[hashAPIKey(token)] = session{User: user, Expires: time.Now().Add(sessionLifetime).Unix()}
	return token, nil
}

func setSessionCookie(c echo.Context, token string) {
	proto, _, _ := strings.Cut(c.Request().Header.Get("X-Forwarded-Proto"), ",")
	cookie := &http.Cookie{
		Name:     sessionCookie,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   c.IsTLS() || strings.EqualFold(strings.TrimSpace(proto), "https"),
		MaxAge:   int(sessionLifetime / time.Second),
	}
	if token == "" {
		cookie.MaxAge = -1
	}
	c.SetCookie(cookie)
}

// snapshot describes an account for the change history.
func (u account) snapshot() map[string]any {
	return map[string]any{"id": u.ID, "name": u.Username, "role": u.Role}
}

func (h *AuthHandler) record(actor, action string, before, after *account) {
	if h.OnUserChange == nil {
		return
	}
	var id int64
	var was, is map[string]any
	if before != nil {
		id, was = before.ID, before.snapshot()
	}
	if after != nil {
		id, is = after.ID, after.snapshot()
		if before != nil && before.PasswordHash != after.PasswordHash {
			is["password"] = "changed"
		}
	}
	h.OnUserChange(actor, action, id, was, is)
}

// Setup creates the first account, an admin, and turns login on.
// POST /auth/setup
func (h *AuthHandler) Setup(c echo.Context) error {
	var req loginRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request")
	}
	username, err := validUsername(req.Username)
	if err != nil {
		return err
	}
	hash, err := hashPassword(req.Password)
	if err != nil {
		return err
	}
	var token string
	var user account
	if err := h.update(func(s *authState) (*authState, error) {
		if s != nil {
			return nil, echo.NewHTTPError(http.StatusConflict, "login is already set up")
		}
		s = &authState{Sessions: map[string]session{}}
		user = s.add(username, RoleAdmin, hash)
		token, err = newSession(s, user.ID)
		return s, err
	}); err != nil {
		return err
	}
	h.record("user: "+user.Username, "insert", nil, &user)
	setSessionCookie(c, token)
	return c.JSON(http.StatusCreated, signedIn(user))
}

// dummyHash is compared against for unknown usernames, so that they take as
// long to refuse as wrong passwords.
var dummyHash = sync.OnceValue(func() []byte {
	hash, _ := bcrypt.GenerateFromPassword([]byte("not a password"), bcryptCost)
	return hash
})

// verify checks the password of the account find picks. Repeated failures are
// refused for a while, per client address and overall.
func (h *AuthHandler) verify(c echo.Context, find func(*authState) *account, password string) (account, error) {
	h.guard.Lock()
	defer h.guard.Unlock()

	ip := c.RealIP()
	limiter := h.failures[ip]
	if limiter == nil {
		if len(h.failures) >= 1000 {
			h.failures = map[string]*rate.Limiter{}
		}
		limiter = rate.NewLimiter(rate.Every(30*time.Second), 5)
		h.failures[ip] = limiter
	}
	if limiter.Tokens() < 1 || h.global.Tokens() < 1 {
		c.Response().Header().Set("Retry-After", "30")
		return account{}, echo.NewHTTPError(http.StatusTooManyRequests, "too many failed attempts, try again shortly")
	}

	var user account
	found := false
	h.mu.RLock()
	if h.state != nil {
		if u := find(h.state); u != nil {
			user, found = *u, true
		}
	}
	h.mu.RUnlock()

	hash := []byte(user.PasswordHash)
	if !found {
		hash = dummyHash()
	}
	if bcrypt.CompareHashAndPassword(hash, []byte(password)) != nil || !found {
		limiter.Allow()
		h.global.Allow()
		log.Warn().Str("client", ip).Msg("failed login")
		return account{}, echo.NewHTTPError(http.StatusUnauthorized, "wrong username or password")
	}
	return user, nil
}

// Login POST /auth/login
func (h *AuthHandler) Login(c echo.Context) error {
	var req loginRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request")
	}
	if enabled, _ := h.current(c); !enabled {
		return echo.NewHTTPError(http.StatusBadRequest, "login is not set up")
	}
	user, err := h.verify(c, func(s *authState) *account { return s.findName(req.Username) }, req.Password)
	if err != nil {
		return err
	}
	var token string
	if err := h.update(func(s *authState) (_ *authState, err error) {
		if s == nil || s.find(user.ID) == nil || s.find(user.ID).PasswordHash != user.PasswordHash {
			return nil, echo.NewHTTPError(http.StatusConflict, "the account changed, try again")
		}
		user = *s.find(user.ID)
		token, err = newSession(s, user.ID)
		return s, err
	}); err != nil {
		return err
	}
	setSessionCookie(c, token)
	return c.JSON(http.StatusOK, signedIn(user))
}

// Logout ends this session. POST /auth/logout
func (h *AuthHandler) Logout(c echo.Context) error {
	if cookie, err := c.Cookie(sessionCookie); err == nil && cookie.Value != "" {
		if _, user := h.current(c); user != nil {
			if err := h.update(func(s *authState) (*authState, error) {
				if s != nil {
					delete(s.Sessions, hashAPIKey(cookie.Value))
				}
				return s, nil
			}); err != nil {
				return err
			}
		}
	}
	setSessionCookie(c, "")
	return c.NoContent(http.StatusNoContent)
}

// requireUser returns the signed-in account of an account route.
func (h *AuthHandler) requireUser(c echo.Context) (account, error) {
	enabled, user := h.current(c)
	if !enabled {
		return account{}, echo.NewHTTPError(http.StatusBadRequest, "login is not set up")
	}
	if user == nil {
		return account{}, echo.NewHTTPError(http.StatusUnauthorized, "login required")
	}
	return *user, nil
}

func (h *AuthHandler) requireAdmin(c echo.Context) (account, error) {
	user, err := h.requireUser(c)
	if err == nil && user.Role != RoleAdmin {
		err = echo.NewHTTPError(http.StatusForbidden, "only an admin can do this")
	}
	return user, err
}

// confirmPassword checks the signed-in user's own password again.
func (h *AuthHandler) confirmPassword(c echo.Context, user account, password string) error {
	_, err := h.verify(c, func(s *authState) *account { return s.find(user.ID) }, password)
	return wrongCurrentPassword(err)
}

// ChangeCredentials sets the signed-in user's own username and password and
// signs out their other sessions. PUT /auth/credentials
func (h *AuthHandler) ChangeCredentials(c echo.Context) error {
	me, err := h.requireUser(c)
	if err != nil {
		return err
	}
	var req loginRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request")
	}
	username, err := validUsername(req.Username)
	if err != nil {
		return err
	}
	hash, err := hashPassword(req.Password)
	if err != nil {
		return err
	}
	if err := h.confirmPassword(c, me, req.CurrentPassword); err != nil {
		return err
	}
	var token string
	var before, after account
	if err := h.update(func(s *authState) (_ *authState, err error) {
		if s == nil || s.find(me.ID) == nil {
			return nil, echo.NewHTTPError(http.StatusConflict, "the account no longer exists")
		}
		if other := s.findName(username); other != nil && other.ID != me.ID {
			return nil, errNameTaken()
		}
		u := s.find(me.ID)
		before = *u
		u.Username, u.PasswordHash = username, hash
		after = *u
		s.signOut(me.ID, "")
		token, err = newSession(s, me.ID)
		return s, err
	}); err != nil {
		return err
	}
	h.record("user: "+before.Username, "update", &before, &after)
	setSessionCookie(c, token)
	return c.JSON(http.StatusOK, signedIn(after))
}

// Disable turns login off and removes every account. POST /auth/disable
func (h *AuthHandler) Disable(c echo.Context) error {
	me, err := h.requireAdmin(c)
	if err != nil {
		return err
	}
	var req loginRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request")
	}
	if err := h.confirmPassword(c, me, req.Password); err != nil {
		return err
	}
	if err := h.update(func(*authState) (*authState, error) { return nil, nil }); err != nil {
		return err
	}
	h.record("user: "+me.Username, "delete", &me, nil)
	setSessionCookie(c, "")
	return c.JSON(http.StatusOK, loginOff)
}

// wrongCurrentPassword keeps a mistyped password from looking like an expired
// session to the web app, which treats 401 as "sign in again".
func wrongCurrentPassword(err error) error {
	var he *echo.HTTPError
	if errors.As(err, &he) && he.Code == http.StatusUnauthorized {
		return echo.NewHTTPError(http.StatusForbidden, "current password is wrong")
	}
	return err
}

// ─── User management (admin) ────────────────────────────────────────────────

// User describes an account without its password.
type User struct {
	ID        int64  `json:"id"`
	Username  string `json:"username"`
	Role      string `json:"role"`
	CreatedAt string `json:"created_at"`
}

func (u account) public() User {
	return User{ID: u.ID, Username: u.Username, Role: u.Role, CreatedAt: u.CreatedAt}
}

// ListUsers GET /users
func (h *AuthHandler) ListUsers(c echo.Context) error {
	if _, err := h.requireAdmin(c); err != nil {
		return err
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	users := []User{}
	if h.state != nil {
		for _, u := range h.state.Users {
			users = append(users, u.public())
		}
	}
	return c.JSON(http.StatusOK, users)
}

// CreateUser POST /users {username, password, role}
func (h *AuthHandler) CreateUser(c echo.Context) error {
	me, err := h.requireAdmin(c)
	if err != nil {
		return err
	}
	var req loginRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request")
	}
	username, err := validUsername(req.Username)
	if err != nil {
		return err
	}
	if !validRole(req.Role) {
		return echo.NewHTTPError(http.StatusBadRequest, "role must be admin, editor or viewer")
	}
	hash, err := hashPassword(req.Password)
	if err != nil {
		return err
	}
	var user account
	if err := h.update(func(s *authState) (*authState, error) {
		switch {
		case s == nil:
			return nil, echo.NewHTTPError(http.StatusConflict, "login was turned off")
		case s.findName(username) != nil:
			return nil, errNameTaken()
		case len(s.Users) >= maxUsers:
			return nil, echo.NewHTTPError(http.StatusConflict, "too many users")
		}
		user = s.add(username, req.Role, hash)
		return s, nil
	}); err != nil {
		return err
	}
	h.record("user: "+me.Username, "insert", nil, &user)
	return c.JSON(http.StatusCreated, user.public())
}

func userParam(c echo.Context) (int64, error) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil {
		return 0, echo.NewHTTPError(http.StatusBadRequest, "invalid id")
	}
	return id, nil
}

func errLastAdmin() error {
	return echo.NewHTTPError(http.StatusConflict, "there must be at least one admin")
}

// UpdateUser changes another account's name, role or password; fields left
// empty keep their value. A new password signs that user out.
// PUT /users/:id
func (h *AuthHandler) UpdateUser(c echo.Context) error {
	me, err := h.requireAdmin(c)
	if err != nil {
		return err
	}
	id, err := userParam(c)
	if err != nil {
		return err
	}
	var req loginRequest
	if err := c.Bind(&req); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid request")
	}
	if req.Role != "" && !validRole(req.Role) {
		return echo.NewHTTPError(http.StatusBadRequest, "role must be admin, editor or viewer")
	}
	username := ""
	if strings.TrimSpace(req.Username) != "" {
		if username, err = validUsername(req.Username); err != nil {
			return err
		}
	}
	hash := ""
	if req.Password != "" {
		if id == me.ID {
			return echo.NewHTTPError(http.StatusBadRequest, "change your own password with your current one")
		}
		if hash, err = hashPassword(req.Password); err != nil {
			return err
		}
	}
	var before, after account
	if err := h.update(func(s *authState) (*authState, error) {
		if s == nil || s.find(id) == nil {
			return nil, echo.NewHTTPError(http.StatusNotFound, "user not found")
		}
		u := s.find(id)
		before = *u
		if username != "" {
			if other := s.findName(username); other != nil && other.ID != id {
				return nil, errNameTaken()
			}
			u.Username = username
		}
		if req.Role != "" {
			u.Role = req.Role
		}
		if hash != "" {
			u.PasswordHash = hash
			s.signOut(id, "")
		}
		after = *u
		if s.admins() == 0 {
			return nil, errLastAdmin()
		}
		return s, nil
	}); err != nil {
		return err
	}
	h.record("user: "+me.Username, "update", &before, &after)
	return c.JSON(http.StatusOK, after.public())
}

// DeleteUser removes an account and signs it out. DELETE /users/:id
func (h *AuthHandler) DeleteUser(c echo.Context) error {
	me, err := h.requireAdmin(c)
	if err != nil {
		return err
	}
	id, err := userParam(c)
	if err != nil {
		return err
	}
	if id == me.ID {
		return echo.NewHTTPError(http.StatusConflict, "you cannot delete your own account")
	}
	var gone account
	if err := h.update(func(s *authState) (*authState, error) {
		if s == nil || s.find(id) == nil {
			return nil, echo.NewHTTPError(http.StatusNotFound, "user not found")
		}
		gone = *s.find(id)
		s.Users = slices.DeleteFunc(s.Users, func(u account) bool { return u.ID == id })
		s.signOut(id, "")
		if s.admins() == 0 {
			return nil, errLastAdmin()
		}
		return s, nil
	}); err != nil {
		return err
	}
	h.record("user: "+me.Username, "delete", &gone, nil)
	return c.NoContent(http.StatusNoContent)
}
