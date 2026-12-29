# Validation

- Always validate plugin changes on both desktop and mobile before marking them complete.
- For UI and CSS changes, check the rendered UI and interactions in Obsidian in both Reading view and Live Preview where applicable. Include narrow phone widths, touch input without hover, overflow, spacing, icons, and links/buttons. A build or unit tests alone are insufficient.
- Use a real mobile device when available. Otherwise use Obsidian mobile emulation (`dev:mobile on`) with a phone viewport and touch emulation; report explicitly that validation was emulated. Adding `.is-mobile` alone is not a full mobile check.
- Verify both collapsed and expanded states for collapsible UI, and that unrelated controls and text selection still work. Fix failures and repeat the affected checks.
- Restore the original desktop/emulation state after testing. Summarize the environments checked and any remaining limitations.

Reference: [Syntaqx on real devices and emulators](https://www.syntaqx.com/docs/quality/cross-platform-testing#real-devices-emulators-and-device-clouds) distinguishes responsive checks in emulation from validation on actual device hardware.
