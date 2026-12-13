// Package notes serves saved help desk notes from a single folder.
//
// The note name comes straight from the request, so treat it as untrusted
// input. Fix ReadNote so it can only ever read files inside baseDir.
package notes

import (
	"os"
	"path/filepath"
)

// ReadNote returns the contents of the note called name inside baseDir.
// Names look like "welcome.txt" or "2026/todo.txt".
func ReadNote(baseDir, name string) ([]byte, error) {
	// VULNERABLE: filepath.Join happily resolves "../", so a name such as
	// "../secret.txt" walks out of baseDir and reads any file it can reach.
	return os.ReadFile(filepath.Join(baseDir, name))
}
