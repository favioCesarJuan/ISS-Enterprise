# External Playbook Bridge (`mjmirza/app-store-compliance`)

## Why Layer 2 Stays External to MIT Governance Repos
- **Upstream Repository**: `https://github.com/mjmirza/app-store-compliance`
- **Upstream License**: `OpenRoots Agent License 2.3` (`LicenseRef-OpenRoots-ORA-2.3`).
  - Free for individuals, nonprofits, schools, governments, and companies at or below **USD 20,000,000** annual gross revenue (`0.5%` royalty on attributable revenue exceeding USD 20M; AI training requires a separate Compute license).
  - Because `STNG-framework` and `ISS-Enterprise` distribute under **MIT** and never vendor third-party non-MIT runtimes, the upstream playbook MUST remain an optional external clone outside repository source trees (just like `Semgrep` and NVIDIA `SkillSpector`).
- **Scope Hygiene**: Never run upstream `install.sh --tool all` globally if non-mobile repositories share your machine, as it modifies user-wide IDE hook configs (`~/.claude/settings.json`, `~/.gemini/settings.json`, `~/.cursor/hooks.json`). Prefer the isolated per-project Layer 1 hook + Layer 2 bridge below.

---

## Isolated Installation & Quarantine Verification
```bash
# 1. Install into the isolated governance tools directory (runs skill-security-scanner >= 85 + bash syntax check)
node .agents/hooks/app-store-compliance-guard.js --install-playbook

# 2. Or specify a custom checkout path via environment override
export APP_STORE_COMPLIANCE_DIR="$HOME/.config/agent-governance/tools/app-store-compliance"

# 3. Run unified Layer 1 + Layer 2 scan on a mobile app
node .agents/hooks/app-store-compliance-guard.js --audit . --deep
```

## Available Upstream Deep Tools (When Installed Externally)
Assuming `ROOT="$HOME/.config/agent-governance/tools/app-store-compliance"`:
- **Deep native scanner**: `bash "$ROOT/agent-os/hooks/app-store-compliance-guard.sh" ./apps/mobile`
- **Metadata & fastlane locale auditor**: `python3 "$ROOT/scripts/metadata-audit.py" ./metadata`
- **PrivacyInfo.xcprivacy validator**: `python3 "$ROOT/scripts/validate-privacy-manifest.py" ./apps/mobile`
- **Regional deadlines (EU/US/Global)**: `python3 "$ROOT/scripts/deadline-checker.py"`
- **Full release gate**: `python3 "$ROOT/scripts/release-audit.py" ./apps/mobile`
