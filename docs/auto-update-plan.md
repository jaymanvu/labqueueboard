# Auto-update (planned, not built yet)

Comes right after the personal layouts (1.14.0).

- Every app checks GitHub for a newer release now and then. One that can't reach GitHub, download or write to the update
  folder does nothing and says nothing.
- One that can puts the installer in the **update folder** on the shared drive, unless it is already there.
- Every app watches that folder and updates itself from it, on the next restart or when someone clicks **Update now**.
- An app only runs an installer that is complete and matches the checksum published with the release.
- The update folder is `M:\Engineering\Metrology\TASKROUTING\autoupdate` by default, so nobody has to set it on each PC.
- One last install by hand is needed on each PC, to get the version that can do this.

To settle first: whether the lab's PCs allow installs without administrator rights, and whether the releases can be
downloaded without a key (only when the repository is public).
