# ONKOSTAR import security

Set `OVIS_IMPORT_CREDENTIAL_MODE` in the site's `.env`. Run `sh init.sh` from the Linux checkout with the account that owns the file and runs Docker Compose.

| Value | Database logins | When the import runs |
| --- | --- | --- |
| `env-file` (default) | Read from the owner's private `.env` | Automatic imports supported |
| `encrypted-file` | Stored in an age-encrypted file | Enter the passphrase once with `sh init.sh`. Automatic imports can run until lock or host reboot. |
| `prompt-per-import` | Enter usernames and passwords at the terminal for one run | Run `sh init.sh` for each import. Starting Compose leaves the importer idle. |

Setup restricts `.env` to its owner and copies the certificates. In `encrypted-file` mode, choose whether to encrypt the existing logins or enter new ones. Setup clears the login fields after saving the encrypted file. Both protected modes include the UTMS database login for `STUDY_SYSTEM=LMU` or `UTMS_LMU`.

When switching to `prompt-per-import`, setup asks before clearing existing login fields and removes the unlocked runtime copy. A previous encrypted file is retained for switching back. Manual entry is hidden for passwords and its values exist only in the running processes. Starting another import requires fresh input. As with unlocked imports, a host administrator can access the running process and active swap can persist memory pages.

To switch back to `env-file`, set the mode and run `sh init.sh`. If you have an encrypted file, enter its passphrase to restore the database logins. If you used only manual entry, enter the database logins in `.env` before starting the automatic importer. Existing installations can keep using `env` and `age` as aliases for `env-file` and `encrypted-file`.

<details>
<summary>Host requirements, image deployments and scheduled imports</summary>

- **Image deployments** using `-f compose-image.yaml` run `sh init.sh -f compose-image.yaml` with an updated ONKOSTAR image. A configured `COMPOSE_FILE` is picked up automatically.
- **Scheduled imports** can run `docker compose run --rm --no-deps -T ovis-backend-data-import sh /app/import.sh --once` after unlock. A locked run of this command exits with an error. Upload and subsequent preprocessing use the site's existing refresh workflow.
- **Lock or change logins** with `sh ovis-unlock.sh lock`. To change them, follow with `sh ovis-unlock.sh configure`, then unlock again.
- **Linux host** with rootful Docker and tmpfs/ramfs under `/run/ovis-import`. If swap is active, the unlock command warns and continues. Linux may write decrypted credentials to swap. The image supplies age and Python. Back up `/etc/ovis-import/credentials.age` and keep the passphrase separately. Root or a Docker administrator can read the unlocked credentials. These paths serve one OVis installation per host.

CREDOS uses export files. The two protected credential modes apply to direct ONKOSTAR imports in the main Compose stacks.

</details>
