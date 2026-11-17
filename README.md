# ScriptSolo — Screenwriting Studio

A local, distraction-free screenwriting web application inspired by [WriterSolo](https://writersolo.com).

## Quick Start

Run the zero-dependency local Python server from this folder:

```bash
python3 server.py
```

Your default browser will open automatically at `http://127.0.0.1:4173/`.

## Features

- **All 14 Formatting Elements**:
  - `Scene`, `Action`, `Character`, `Parenthetical (Parens)`, `Dialogue`, `Transition`, `Shot`, `Text`, `Note`, `Outline`, `New Act`, `End Act`, `Sequence`, and `Dual Dialogue` (side-by-side two-column layout).
- **Customizable Keyboard Shortcuts**:
  - Click **⌨ Shortcuts** in the top bar (or press `⌘/` on Mac / `Ctrl+/` on Windows/Linux) to record custom key combinations for any of the 14 formatting elements or editor commands, switch between **WriterSolo (`Alt+Key`)** and **Numeric (`Ctrl+1..9`)** presets, or clear/reset bindings.
- **Import & Save Documents**:
  - **Native Project** (`.script.json`)
  - **Fountain** (`.fountain`)
  - **Final Draft XML** (`.fdx`)
  - **Plain Text** (`.txt`)
  - **Print / Export PDF** (`⌘P` / `Ctrl+P`) with US Letter screenplay pagination and optional Title Page.
  - Automatic local recovery via `localStorage`.
- **Smart Screenplay Workflow**:
  - Smart `Enter` transitions (e.g. `Character` → `Dialogue`, empty `Dialogue` → `Action`).
  - `Tab` / `Shift+Tab` quick element cycling.
  - Autocomplete for Characters, Scene Headings (`INT.`/`EXT.`, locations, time of day), and Transitions.
  - Collapsible **Outline & Scenes** and **Characters** navigator sidebar, Find & Replace, Dark/Light theme, and Focus Mode.
