"""Read logins from the attached terminal. Only the parent importer reads stdout."""

import getpass
import json
import os
import sys
import warnings


def read_logins():
    warnings.simplefilter("error", getpass.GetPassWarning)
    if not sys.stdin.isatty() or sys.stdout.isatty():
        raise ValueError("Run sh init.sh in a terminal for a manual import.")
    sources = ["onkostar"]
    if os.environ.get("STUDY_SYSTEM", "").strip().upper() in ("LMU", "UTMS_LMU"):
        sources.append("utms")
    logins = {}
    for source in sources:
        print(f"{source.upper()} user: ", end="", file=sys.stderr, flush=True)
        user = input()
        password = getpass.getpass(f"{source.upper()} password: ")
        if not user or not password:
            raise ValueError("Each database requires a username and password.")
        logins[source] = {"user": user, "password": password}
    return logins


if __name__ == "__main__":
    try:
        json.dump(read_logins(), sys.stdout)
    except (KeyboardInterrupt, EOFError, getpass.GetPassWarning):
        sys.exit("Manual credential entry cancelled.")
    except (ValueError, OSError) as error:
        sys.exit(str(error))
