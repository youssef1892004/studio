//go:build windows

package disk

// CheckAvailableSpace returns nil if there is enough space, or error if full.
// On Windows, this is a stub or we can implement using GetDiskFreeSpaceEx if needed.
// For now, we assume usage is fine on Windows dev environment.
func CheckAvailableSpace(path string, minRatio float64) error {
	// Stub: Always success on Windows for now to avoid syscall complexity
	return nil
}

// Usage returns the usage ratio (0.0 to 1.0)
func Usage(path string) (float64, error) {
	return 0.0, nil
}
