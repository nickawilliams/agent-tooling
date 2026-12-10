#!/bin/bash

#?/name     setup.sh — Setup script for the base cloud environment
#?/version  2.1.0
#?/synopsis Sent to the environment by `cloud-env apply base`
#?/description
 # Gives a cloud session the same Claude Code setup a workstation has, as
 # far as the cloud allows: this marketplace's plugins, and the linked
 # items (skills, output styles, hooks) that
 # `clients/claude/scripts/install` links into a config dir.
 #
 # Shortcut: the global instructions are left out, through the config
 # dir's `.agent-tooling-ignore`. They hold rules that assume I am
 # present, above all to stop when Graphiti is unavailable, which halts
 # a session that has no connectors. The intended fix is to split them
 # so the parts that hold unattended load everywhere; see `DESIGN.md`,
 # Cloud environments.
 #
 # Not run on a workstation: the cloud runs it as root with HOME=/root,
 # before Claude Code launches, the first time a session starts in the
 # environment, then snapshots the filesystem and skips it until the
 # script changes or the snapshot expires (about seven days). The session
 # runs as the same user, so what lands in /root/.claude is what it reads.
 #
 # Two different lifetimes follow from that:
 #
 # - Plugins come from the marketplace on GitHub, so Claude Code updates
 #   them in the background after a session's first message.
 # - Linked items point into a clone of this repo made here, so they stay
 #   as they were when the snapshot was built.
 #
 # Every step tolerates failure, because a non-zero exit stops the
 # session from starting at all. Plain bash: nothing from a workstation
 # is on the cloud VM, so module-sh is fetched for `install` to use.
 ##

readonly SRC=/opt/agent-tooling
readonly MODULE_SRC=/opt/module-sh
readonly LOG=/root/setup.log

{
  echo "== $(date -u +%Y-%m-%dT%H:%M:%SZ) base setup"

  echo "== plugins"
  claude plugin marketplace add nickawilliams/agent-tooling || true
  claude plugin install auto-title@nickawilliams || true
  claude plugin install open-threads@nickawilliams || true
  claude plugin install pr@nickawilliams || true

  echo "== linked items"
  if git clone -q --depth 1 \
      https://github.com/nickawilliams/module-sh "${MODULE_SRC}" \
      && install -m 0755 "${MODULE_SRC}/src/module.sh" \
        /usr/local/bin/module; then
    echo "module-sh ok"
  else
    echo "module-sh FAILED"
  fi

  if git clone -q --depth 1 \
      https://github.com/nickawilliams/agent-tooling "${SRC}"; then
    mkdir -p /root/.claude
    echo "instructions/AGENTS.md" > /root/.claude/.agent-tooling-ignore
    "${SRC}/clients/claude/scripts/install" /root/.claude \
      || echo "install reported problems"
  else
    echo "clone FAILED"
  fi
} > "${LOG}" 2>&1

exit 0
