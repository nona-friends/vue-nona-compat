#!/bin/bash
set -eu
if [ -z "${DISPLAY:-}" ]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends xvfb xauth openbox libgtk-4-1 fonts-dejavu-core xdotool xclip dbus-x11 python3-pyatspi at-spi2-core scrot > /tmp/packages
  for exe in node nodejs chromium google-chrome firefox electron; do
    if command -v "$exe"; then exit 1; fi
  done
  dpkg-query -W libgtk-4-1
  ldd /native
  export LANG=C.UTF-8 GDK_BACKEND=x11 GSK_RENDERER=cairo GTK_A11Y=atspi
  exec timeout 60 dbus-run-session -- xvfb-run -a bash /desktop.sh "$1"
fi
set -x
openbox &
timeout 10 bash -c 'until xdotool get_desktop >/dev/null 2>&1; do sleep .05; done'
/native > >(tee /tmp/events) &
pid=$!
trap 'status=$?; if [ "$status" != 0 ]; then scrot -o /receipts/failure.png || true; fi; cat /tmp/events' EXIT
expect() {
  for i in {1..200}; do
    if grep -Fxq "$1" /tmp/events; then return; fi
    kill -0 "$pid"
    sleep .05
  done
  echo "Missing $1"
  exit 1
}
click_button() {
  python3 - "$pid" "$id" "$1" <<'PY'
import subprocess
import sys
import time
import pyatspi

pid, window_id, name = int(sys.argv[1]), sys.argv[2], sys.argv[3]
desktop = pyatspi.Registry.getDesktop(0)
deadline = time.monotonic() + 10

def controls(node):
    yield node
    for child in node:
        yield from controls(child)

while time.monotonic() < deadline:
    try:
        matches = []
        for app in desktop:
            if app.get_process_id() != pid:
                continue
            for node in controls(app):
                if node.name != name or node.getRole() != pyatspi.ROLE_PUSH_BUTTON:
                    continue
                state = node.getState()
                if not all(state.contains(s) for s in (pyatspi.STATE_SHOWING, pyatspi.STATE_SENSITIVE)):
                    continue
                bounds = node.queryComponent().getExtents(pyatspi.WINDOW_COORDS)
                if bounds.width > 0 and bounds.height > 0:
                    matches.append(bounds)
        if len(matches) == 1:
            b = matches[0]
            print(f"live button {name}: {b}", flush=True)
            subprocess.run(["xdotool", "mousemove", "--window", window_id, str(b.x + b.width // 2),
                            str(b.y + b.height // 2), "click", "1"], check=True)
            sys.exit(0)
    except (LookupError, RuntimeError):
        pass
    time.sleep(.05)
for app in desktop:
    print("accessible app", app.name, app.get_process_id(), flush=True)
    if app.get_process_id() == pid:
        for node in controls(app):
            print("accessible node", node.name, node.getRoleName(), node.getState().getStates(), flush=True)
raise SystemExit(f"Missing unique live button {name}")
PY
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
elif [ "$1" = composition ]; then
  click_button 'A action'
  expect 'composition count 1'
  click_button 'Reverse'
  click_button 'A action'
  expect 'composition count 11'
  click_button 'Toggle editor'
  expect 'editor closed'
  click_button 'Toggle editor'
  expect 'editor open'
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
  click_button 'Запустить'
  expect 'rows 1+,2+'
  click_button 'Сменить порядок'
  expect 'rows 2+,1+'
fi
xdotool key alt+F4
wait "$pid"
if [ "$1" = counter ]; then grep -Fx 'closed 10' /tmp/events; else grep -Fx closed /tmp/events; fi
