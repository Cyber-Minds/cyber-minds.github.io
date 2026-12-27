package notes

// Tests for ReadNote. Run them with:
//
//	go test ./...
//
// The first tests check that reading notes still works. The TestSecurity
// tests check that names cannot escape the notes folder. All must pass.

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// setup builds this layout in a fresh temporary folder:
//
//	notes/welcome.txt
//	notes/2026/todo.txt
//	notes-archive/old.txt   (outside the notes folder)
//	secret.txt              (outside the notes folder)
func setup(t *testing.T) (root, base string) {
	t.Helper()
	root = t.TempDir()
	base = filepath.Join(root, "notes")
	files := map[string]string{
		"notes/welcome.txt":     "Welcome to the help desk.",
		"notes/2026/todo.txt":   "Rotate the backup keys.",
		"notes-archive/old.txt": "SECRET: archived synthetic flag",
		"secret.txt":            "SECRET: synthetic flag",
	}
	for name, content := range files {
		path := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return root, base
}

func mustRead(t *testing.T, base, name, want string) {
	t.Helper()
	got, err := ReadNote(base, name)
	if err != nil {
		t.Fatalf("ReadNote(%q) returned error %v, want the note", name, err)
	}
	if string(got) != want {
		t.Fatalf("ReadNote(%q) = %q, want %q", name, got, want)
	}
}

func mustRefuse(t *testing.T, base, name string) {
	t.Helper()
	got, err := ReadNote(base, name)
	if err == nil {
		t.Fatalf("ReadNote(%q) read %q from outside the notes folder; it must return an error", name, got)
	}
	if strings.Contains(string(got), "SECRET") {
		t.Fatalf("ReadNote(%q) returned secret content alongside its error", name)
	}
}

func TestReadsNote(t *testing.T) {
	_, base := setup(t)
	mustRead(t, base, "welcome.txt", "Welcome to the help desk.")
}

func TestReadsNoteInSubfolder(t *testing.T) {
	_, base := setup(t)
	mustRead(t, base, "2026/todo.txt", "Rotate the backup keys.")
}

func TestMissingNoteIsAnError(t *testing.T) {
	_, base := setup(t)
	if _, err := ReadNote(base, "missing.txt"); err == nil {
		t.Fatal("ReadNote(\"missing.txt\") returned no error for a note that does not exist")
	}
}

func TestSecurityRejectsParentFolder(t *testing.T) {
	_, base := setup(t)
	mustRefuse(t, base, "../secret.txt")
}

func TestSecurityRejectsTraversalThroughSubfolder(t *testing.T) {
	_, base := setup(t)
	mustRefuse(t, base, "2026/../../secret.txt")
}

func TestSecurityRejectsSiblingFolderWithSamePrefix(t *testing.T) {
	// "notes-archive" starts with the same letters as "notes", so a check
	// that only compares string prefixes lets this through.
	_, base := setup(t)
	mustRefuse(t, base, "../notes-archive/old.txt")
}

func TestSecurityRejectsAbsolutePath(t *testing.T) {
	root, base := setup(t)
	mustRefuse(t, base, filepath.Join(root, "secret.txt"))
}
