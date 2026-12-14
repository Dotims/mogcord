#!/bin/sh
# Start Mogcord with extra flags from the same files vesktop-bin reads
XDG_CONFIG_HOME=${XDG_CONFIG_HOME:-$HOME/.config}
flags=""
for f in "$XDG_CONFIG_HOME/electron-flags.conf" "$XDG_CONFIG_HOME/vesktop-flags.conf" "$XDG_CONFIG_HOME/vesktop/vesktop-flags.conf"; do
    [ -f "$f" ] && flags="$flags $(grep -v '^[[:space:]]*#' "$f" | grep -v '^[[:space:]]*$' | tr '\n' ' ')"
done
# shellcheck disable=SC2086
exec /opt/vesktop/vesktop $flags "$@"
