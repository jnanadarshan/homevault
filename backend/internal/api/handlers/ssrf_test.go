package handlers

import (
	"net"
	"testing"
)

func TestBlockedAddresses(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "192.168.1.1", "169.254.169.254", "100.100.100.100",
		"0.1.2.3", "::1", "::ffff:127.0.0.1", "64:ff9b::a00:1", "2002:7f00:1::", "fd00::1", "255.255.255.255"} {
		if !isBlockedIP(net.ParseIP(ip)) {
			t.Errorf("%s allowed", ip)
		}
	}
	for _, ip := range []string{"93.184.216.34", "::ffff:8.8.8.8", "2606:4700::1111"} {
		if isBlockedIP(net.ParseIP(ip)) {
			t.Errorf("%s blocked", ip)
		}
	}
}
