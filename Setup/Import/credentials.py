#!/usr/bin/python3 -I
"""Linux host CLI: store ONKOSTAR/UTMS logins with age; unlock until reboot."""

import argparse
import fcntl
import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import stat
import subprocess
import sys
import tempfile
import warnings


STORE = Path("/etc/ovis-import")
# Compose keeps the importer's original read-only mount even on a one-off run.
RUNTIME = Path("/run/ovis-unlock" if os.environ.get("OVIS_UNLOCK_HELPER") == "1" else "/run/ovis-import")


def private_dir(path):
    path.mkdir(mode=0o700, exist_ok=True)
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
        raise ValueError(f"{path} must be a root-owned directory writable only by root.")
    # Docker creates new bind directories with 0755. Restrict them before use.
    path.chmod(0o700)


def require_ram():
    fs = subprocess.check_output(["stat", "-f", "-c", "%T", RUNTIME], text=True)
    if fs.strip() not in ("tmpfs", "ramfs"):
        raise ValueError(f"{RUNTIME} must be on tmpfs or ramfs.")
    # Even if tmpfs itself cannot swap, the reader's process memory can.
    if len(Path("/proc/swaps").read_text().splitlines()) > 1:
        print("Warning: swap is active. Linux may write decrypted credentials to swap.", file=sys.stderr)


def save(path, data):
    # Same private directory + rename: a reader sees either complete version.
    stage = path.with_suffix(".new")
    stage.unlink(missing_ok=True)
    try:
        with stage.open("xb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        stage.replace(path)
    finally:
        stage.unlink(missing_ok=True)


def validate(data):
    try:
        obj = json.loads(data)
        if not isinstance(obj, dict) or "onkostar" not in obj or obj.keys() - {"onkostar", "utms"}:
            raise ValueError()
        for login in obj.values():
            if not isinstance(login, dict) or login.keys() != {"user", "password"}:
                raise ValueError()
            if not all(isinstance(value, str) and value for value in login.values()):
                raise ValueError()
    except (ValueError, TypeError):
        # Never include the decrypted document or parser excerpts in diagnostics.
        raise ValueError("Invalid import credential bundle.") from None
    return obj


PREFIX = {"onkostar": "ONKOSTAR_DB_", "utms": "UTMS_DB_"}
ENV_KEYS = {prefix + field for prefix in PREFIX.values() for field in ("USER", "PASSWORD")}
# Locate complete dotenv assignments, including multiline quotes, without
# evaluating them. Compose itself supplies the decoded values.
ASSIGNMENT = re.compile(
    r"""^[ \t]*(?:export[ \t]+)?(?P<key>[\w.\[\]-]+)[ \t]*[=:][ \t]*"""
    r"""(?P<value>'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|[^\r\n]*)""",
    re.MULTILINE,
)


def env_value(value):
    if not value:
        return ""
    # Compose double quotes expand $$ to one dollar. Use the dotenv octal
    # escapes for backslash and quote to keep trailing backslashes unambiguous.
    return '"' + (value.replace("\\", r"\0134").replace('"', r"\0042").replace("$", "$$")
                  .replace("\r", r"\r").replace("\n", r"\n").replace("\t", r"\t")) + '"'


def write_env(path, original, logins):
    values = {} if logins else {key: "" for key in ENV_KEYS}
    for name, login in logins.items():
        for field, value in login.items():
            values[PREFIX[name] + field.upper()] = env_value(value)
    missing = set(values)

    def replace(match):
        key = match["key"]
        if key not in values:
            return match[0]
        missing.discard(key)
        prefix = match[0][:match.start("value") - match.start()]
        return prefix + values[key]

    updated = ASSIGNMENT.sub(replace, original.decode("utf-8-sig"))
    newline = "\r\n" if b"\r\n" in original else "\n"
    for key in sorted(missing):
        if values[key]:
            if updated and not updated.endswith("\n"):
                updated += newline
            updated += key + "=" + values[key] + newline
    encoded = updated.encode("utf-8-sig" if original.startswith(b"\xef\xbb\xbf") else "utf-8")
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or path.read_bytes() != original:
        raise ValueError(".env changed during setup. Run sh init.sh again.")
    if encoded == original:
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".ovis-init-", delete=False) as temp:
        stage = Path(temp.name)
        try:
            os.fchown(temp.fileno(), info.st_uid, info.st_gid)
            os.fchmod(temp.fileno(), 0o600)
            temp.write(encoded)
            temp.flush()
            os.fsync(temp.fileno())
            stage.replace(path)
        finally:
            stage.unlink(missing_ok=True)


def prompt_logins(names):
    warnings.simplefilter("error", getpass.GetPassWarning)
    return {name: {"user": input(f"{name} user: "), "password": getpass.getpass(f"{name} password: ")}
            for name in names}


def init_site(mode, encrypted, active, with_utms):
    path = Path("/site/.env")
    original = path.read_bytes()
    settings = Path("/opt/ovis-init")
    if hashlib.sha256(original).hexdigest() != (settings / "checksum").read_text().split()[0]:
        raise ValueError(".env changed while reading its settings. Run sh init.sh again.")
    config = json.loads((settings / "logins").read_bytes())["services"]["settings"]
    if config["image"] != "ovis-init:onkostar-" + mode:
        raise ValueError("Import mode changed during setup. Run sh init.sh again.")
    env = config["environment"]
    literal_dollar = env["OVIS_LITERAL_DOLLAR"]
    if literal_dollar not in ("$", "$$"):
        raise ValueError("Cannot interpret the credentials rendered by Docker Compose.")
    names = ["onkostar", "utms"] if with_utms else ["onkostar"]
    supplied = {name: {field: env[PREFIX[name] + field.upper()].replace(literal_dollar, "$")
                       for field in ("user", "password")}
                for name in PREFIX}
    marker = STORE / "env-restored"
    if mode == "prompt-per-import":
        if any(login["user"] or login["password"] for login in supplied.values()):
            print("Manual imports ask for the database logins each time.")
            answer = input("Clear the current database login fields from .env? [yes/no] ").strip().lower()
            if answer not in ("y", "yes", "j", "ja"):
                raise ValueError("Setup cancelled. The login fields were kept.")
        write_env(path, original, {})
        active.unlink(missing_ok=True)
        active.with_suffix(".new").unlink(missing_ok=True)
        marker.unlink(missing_ok=True)
        print("Manual import enabled. Enter the database logins for this run.")
        return
    if mode in ("env", "env-file"):
        if not encrypted.exists() or (marker.exists() and not active.exists()):
            return
        if not sys.stdin.isatty():
            raise ValueError("Run sh init.sh in a terminal to restore the database logins.")
        print("Enter the age passphrase to restore the database logins to .env.", flush=True)
        bundle = validate(subprocess.check_output(["age", "--decrypt", encrypted]))
        if with_utms and "utms" not in bundle:
            raise ValueError("The encrypted file has no UTMS login for this site.")
        write_env(path, original, bundle)
        active.unlink(missing_ok=True)
        save(marker, b"")
        print("Database logins restored to the owner's private .env.")
        return

    has_password = any(login["password"] for login in supplied.values())
    if not has_password and active.exists():
        # Existing installations may still have usernames in the old template.
        # Only remove them if the encrypted logins are already on disk.
        if encrypted.exists() and any(login["user"] for login in supplied.values()):
            write_env(path, original, {})
        print("Source access is already unlocked.")
        return
    if not sys.stdin.isatty():
        raise ValueError("Run sh init.sh in a terminal to unlock the database logins.")
    require_ram()
    if encrypted.exists() and not has_password:
        data = subprocess.check_output(["age", "--decrypt", encrypted])
        bundle = validate(data)
        if with_utms and "utms" not in bundle:
            raise ValueError("The encrypted file has no UTMS login for this site.")
    else:
        reuse = False
        if has_password:
            print("Use the current database logins from .env? Choosing no lets you enter new logins.\n"
                  "After encryption the old login fields will be cleared from .env."
                  + (" The existing encrypted logins will also be replaced." if encrypted.exists() else ""))
            while True:
                answer = input("Use current values? [yes/no] ").strip().lower()
                if answer in ("y", "yes", "j", "ja", "n", "no", "nein"):
                    reuse = answer in ("y", "yes", "j", "ja")
                    break
        if reuse:
            # Keep a configured optional login even if this site currently uses only ONKOSTAR.
            bundle = {name: login for name, login in supplied.items() if name in names or login["password"]}
        else:
            bundle = prompt_logins(names)
        data = json.dumps(bundle).encode()
        if any(not login["user"] or not login["password"] for login in bundle.values()):
            raise ValueError("Each selected database needs both a username and a password. Run sh init.sh again.")
        validate(data)
        cipher = subprocess.run(["age", "--passphrase"], input=data, stdout=subprocess.PIPE, check=True)
        save(encrypted, cipher.stdout)
    write_env(path, original, {})
    marker.unlink(missing_ok=True)
    save(active, data)
    print("Source access unlocked until lock or host reboot.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    configure = actions.add_parser("configure", help="create or replace the encrypted logins")
    configure.add_argument("--with-utms", action="store_true", help="also prompt for UTMS/LMU")
    init = actions.add_parser("init", help="apply the site's credential mode")
    init.add_argument("mode", choices=["env-file", "encrypted-file", "prompt-per-import", "env", "age"])
    actions.add_parser("prepare", help="configure on first use, otherwise unlock")
    actions.add_parser("unlock", help="unlock the saved logins until lock or reboot")
    actions.add_parser("lock", help="remove unlocked logins for future import runs")
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise ValueError("Run this command as root on the OVis Docker host.")
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    private_dir(STORE)
    private_dir(RUNTIME)
    encrypted = STORE / "credentials.age"
    active = RUNTIME / "credentials.json"
    # Serialize configure/unlock/lock, including interactive prompts.
    directory = os.open(STORE, os.O_DIRECTORY)
    try:
        fcntl.flock(directory, fcntl.LOCK_EX)
        if args.action == "lock":
            active.unlink(missing_ok=True)
            active.with_suffix(".new").unlink(missing_ok=True)
            print("Locked for future imports.")
            return
        with_utms = os.environ.get("STUDY_SYSTEM", "").strip().upper() in ("LMU", "UTMS_LMU")
        if args.action == "init":
            init_site(args.mode, encrypted, active, with_utms)
            return
        if args.action == "prepare" and active.exists():
            print("Source access is already unlocked.")
            return
        if not sys.stdin.isatty():
            raise ValueError("A terminal is required for credential entry.")
        if active.exists():
            raise ValueError("Already unlocked; lock before replacing or unlocking again.")
        require_ram()
        if args.action == "configure" or (args.action == "prepare" and not encrypted.exists()):
            bundle = prompt_logins(["onkostar", "utms"] if with_utms or getattr(args, "with_utms", False) else ["onkostar"])
            data = json.dumps(bundle).encode()
            validate(data)
            cipher = subprocess.run(["age", "--passphrase"], input=data, stdout=subprocess.PIPE, check=True)
            save(encrypted, cipher.stdout)
            (STORE / "env-restored").unlink(missing_ok=True)
            print(f"Encrypted logins saved to {encrypted}.")
            if args.action == "configure":
                return
        else:
            data = subprocess.check_output(["age", "--decrypt", encrypted])
            validate(data)
        if with_utms and "utms" not in json.loads(data):
            raise ValueError("STUDY_SYSTEM requires the UTMS login. Run sh ovis-unlock.sh configure.")
        save(active, data)
        (STORE / "env-restored").unlink(missing_ok=True)
        print("Source access unlocked until lock or host reboot.")
    finally:
        os.close(directory)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, getpass.GetPassWarning) as error:
        sys.exit(str(error))
    except (KeyboardInterrupt, EOFError, subprocess.CalledProcessError):
        sys.exit("Credential operation did not complete.")
