# Thin wrappers around scripts/quickstart.py and the test suites.
PY ?= python

.PHONY: up down status logs nuke test datasets replay
up:      ; $(PY) scripts/quickstart.py up
down:    ; $(PY) scripts/quickstart.py down
status:  ; $(PY) scripts/quickstart.py status
logs:    ; $(PY) scripts/quickstart.py logs
nuke:    ; $(PY) scripts/quickstart.py nuke --yes
# Real vendor outages: refresh the dataset, or replay one into the running stack.
#   make replay VENDOR=openai RESOURCE=fireworks-ai
datasets: ; $(PY) datasets/fetch_vendor_incidents.py
replay:   ; $(PY) datasets/replay_incident.py $(VENDOR) $(if $(RESOURCE),--resource $(RESOURCE),)
test:
	cd app/backend && .venv/bin/python -m pytest -q
	cd app/frontend && npm run lint && npm test
