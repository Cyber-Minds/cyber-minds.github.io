// Package notes serves saved help desk notes from a single folder.
//
// Reference fix used by CI. It resolves the requested path and refuses any
// result that is not inside baseDir. It sticks to path/filepath so it builds
// on older Go toolchains too; on Go 1.24+ os.OpenRoot does the same job and
// also refuses symlinks that point outside the folder.
package notes

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// ReadNote returns the contents of the note called name inside baseDir.
// Names look like "welcome.txt" or "2026/todo.txt".
func ReadNote(baseDir, name string) ([]byte, error) {
	if filepath.IsAbs(name) {
		return nil, fmt.Errorf("note %q must be a relative name", name)
	}
	base, err := filepath.Abs(baseDir)
	if err != nil {
		return nil, err
	}
	target := filepath.Join(base, name)
	rel, err := filepath.Rel(base, target)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return nil, fmt.Errorf("note %q is outside the notes folder", name)
	}
	return os.ReadFile(target)
}
