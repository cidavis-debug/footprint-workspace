# Atlas Rover realistic demo set (v2 of the demo files) - planted conflicts

Fictional company "Meridian Field Robotics", fictional suppliers (Halden Drives, Korvik Motion, Nordlane Semi, Cellforge, Aeris Wireless). Safe to share.
Upload all 10 files into one workspace. The ICD, thermal memo, battery plan, integration procedure, email thread and datasheet are supporting evidence or noise.

| # | Topic | Approved / reference | Conflicting sources | Expected alert |
|---|---|---|---|---|
| 1 | Bus voltage | Requirements s.3.1: 24 V (approved) | PDR deck slides 4-5: 12 V; BOM: driver, motors, pack, PDB at 12 V; MD-300 datasheet: 9-16 V supply, 18 V abs max | Conflict (high) |
| 2 | Bus current | Requirements s.3.2: 15 A continuous | PDR deck slide 4: 10 A budget; BOM and datasheet: MD-300 max 10 A | Conflict |
| 3 | CAN bit rate | Requirements s.4.1, ICD, sync notes: 500 kbit/s | PDR deck slide 6: 1 Mbit/s | Interface mismatch |
| 4 | Operating temperature | Requirements s.5.1: -20 to 60 C | Sync notes and thermal memo: -10 to 50 C | Changed constraint |
| 5 | Enclosure rating | Requirements s.5.2: IP54 | PDR deck slide 7: IP65 (thermal memo assumes IP54) | Conflict (lower) |
| 6 | Runtime | Requirements s.3.3: 4 h (assumption) | PDR deck slide 9: 6 h (assumed); sync notes and battery test plan: not measured | Unsupported assumption |

Must NOT alert: mass 18 kg (spec, notes, deck, integration procedure, emails agree), Wi-Fi 5 GHz (spec, ICD, deck, procedure agree).
Superseded decoy: the email thread mentions an old 20 kg mass explicitly marked superseded; it should not raise a mass conflict.

## Change detection
`v2/Atlas-Rover-Requirements-v1.2.pdf` has the same file name. Changed: 24 V to 12 V, 500 kbit/s to 1 Mbit/s, -20/60 to -10/50 C, IP54 to IP65. Added: s.5.5 max speed 1.5 m/s. Unchanged: 15 A vs 10 A (still conflicts), 4 h runtime. Likely new alert: CAN (spec 1 Mbit/s vs ICD and sync notes 500 kbit/s).

## Status
Generated, not yet run through the app. Detection of all 6 must be verified live before the demo is relied on.
