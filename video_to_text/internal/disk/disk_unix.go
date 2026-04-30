//go:build linux || darwin

package disk

import (
	"fmt"
	"syscall"
)

// CheckAvailableSpace checks if the disk usage at path is below the maxRatio (e.g., 0.90).
func CheckAvailableSpace(path string, maxRatio float64) error {
	var stat syscall.Statfs_t
	if err := syscall.Statfs(path, &stat); err != nil {
		return fmt.Errorf("failed to statfs: %w", err)
	}

	// Blocks * BlockSize = Total bytes
	total := stat.Blocks * uint64(stat.Bsize)
	free := stat.Bfree * uint64(stat.Bsize)
	used := total - free

	ratio := float64(used) / float64(total)
	if ratio > maxRatio {
		return fmt.Errorf("disk usage %.2f > max %.2f", ratio, maxRatio)
	}

	return nil
}
