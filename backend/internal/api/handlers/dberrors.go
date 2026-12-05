package handlers

import (
	"database/sql"
	"errors"

	"github.com/rs/zerolog/log"
)

// These record database errors where the request can still be answered, such as
// a list that stays empty. Where carrying on would be unsafe, return the error.

func logQueryError(err error) {
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		log.Error().Err(err).Caller(1).Msg("database query failed")
	}
}

func logExecError(_ sql.Result, err error) {
	if err != nil {
		log.Error().Err(err).Caller(1).Msg("database write failed")
	}
}
