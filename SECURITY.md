# Security and privacy

**What leaves the device.** Nothing. The page has no network access at all (`default-src 'none'`),
and the tests fail if it asks for any address.

**What is stored.** Names, leave, wishes and rosters, in this browser only. Anybody who uses the
same browser profile can read them. "Leave" can say something about somebody's health: do not
write the reason into a name, and send backup files only to people who may know.

**What is opened.** Backup files are taken apart and only known, checked fields are used; names are
shown as text, never as HTML. Tests try both.

**What a result means.** "Proven" means that a separate program has checked the proof for the
rules as they were entered. It does not mean that the rules are the right ones, or that a roster
is legal or healthy.

Please report problems through a private security advisory on the GitHub repository. Never attach
a real roster.
