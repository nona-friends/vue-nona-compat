#!/bin/bash
set -eu
if [ -z "${DISPLAY:-}" ]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends xvfb xauth openbox libgtk-4-1 fonts-dejavu-core xdotool xclip dbus-x11 > /tmp/packages
  for exe in node nodejs chromium google-chrome firefox electron; do
    if command -v "$exe"; then exit 1; fi
  done
  dpkg-query -W libgtk-4-1
  ldd /native
  export LANG=C.UTF-8 GDK_BACKEND=x11 GSK_RENDERER=cairo GTK_A11Y=none
  exec timeout 60 dbus-run-session -- xvfb-run -a bash /desktop.sh "$1"
fi
set -x
openbox &
timeout 10 bash -c 'until xdotool get_desktop >/dev/null 2>&1; do sleep .05; done'
/native > >(tee /tmp/events) &
pid=$!
trap 'cat /tmp/events' EXIT
expect() {
  for i in {1..200}; do
    if grep -Fxq "$1" /tmp/events; then return; fi
    kill -0 "$pid"
    sleep .05
  done
  echo "Missing $1"
  exit 1
}
expect ready
id=$(timeout 10 xdotool search --sync --onlyvisible --pid "$pid" | tail -1)
test -n "$id"
xdotool windowactivate "$id"
timeout 10 bash -c 'until [ "$(xdotool getactivewindow)" = "$1" ]; do sleep .05; done' _ "$id"
if [ "$1" = counter ]; then
  xdotool mousemove --window "$id" 85 36
  for n in {1..10}; do xdotool click 1; expect "count $n"; done
elif [ "$1" = desk ]; then
  xdotool mousemove --window "$id" 100 74 click 1
  printf '%s' 'Печать 250' | xclip -selection clipboard
  xdotool key ctrl+v
  expect 'matched 1'
  xdotool key ctrl+a BackSpace
  expect 'matched 250'
  xdotool mousemove --window "$id" 85 120 click 1
  expect 'matched 125'
else
  xdotool mousemove --window "$id" 80 80 click 1
  paste() {
    printf '%s' "$1" | xclip -selection clipboard
    xdotool key ctrl+v
  }
  paste гн
  expect 'rows empty'
  xdotool key Left
  paste е
  expect 'rows 2+'
  xdotool key shift+Left
  paste е
  xdotool key ctrl+a ctrl+c
  test "$(xclip -o -selection clipboard)" = ген
  paste отсутствует
  timeout 10 bash -c 'until [ "$(grep -c "^rows empty$" /tmp/events)" = 2 ]; do sleep .05; done'
  xdotool key ctrl+a BackSpace
  expect 'rows 1-,2+'
  xdotool mousemove --window "$id" 420 228 click 1
  expect 'rows 1+,2+'
  xdotool mousemove --window "$id" 88 176 click 1
  expect 'rows 2+,1+'
fi
xdotool key alt+F4
wait "$pid"
if [ "$1" = counter ]; then grep -Fx 'closed 10' /tmp/events; else grep -Fx closed /tmp/events; fi
