/**
 * Pre-computed analysis of the fictional "Atlas Rover" demo documents in public/demo/atlas/.
 *
 * Honesty note: this snapshot is a HAND-CURATED pre-analysis, not output captured from the live model. It exists so
 * the demo is fast, free and repeatable. Claims follow the shape in engineering.functions.ts, and every
 * evidence_excerpt is a quote from the text extract-text.ts produces for that file (enforced by demo-seed.test.ts).
 * If a demo file changes, update this snapshot and run the test.
 */
export type DemoClaimType = 'interface' | 'requirement' | 'decision' | 'constraint' | 'assumption'
export type DemoClaimStatus = 'proposed' | 'preferred' | 'approved' | 'superseded' | 'unknown'
export type DemoClaim = {
  key: string
  type: DemoClaimType
  subject: string
  attribute: string
  value: string
  unit: string | null
  affected_systems: string[]
  status: DemoClaimStatus
  evidence_excerpt: string
  confidence: number
}
export type DemoSource = { file: string; summary: string; claims: DemoClaim[] }
export type DemoAlert = {
  new_claim: string
  related_claim: string | null
  alert_type: 'possible_conflict' | 'changed_constraint' | 'interface_mismatch' | 'unsupported_assumption'
  severity: 'low' | 'medium' | 'high'
  title: string
  summary: string
  affected_systems: string[]
}

export const DEMO_WORKSPACE_NAME = 'Atlas Rover (demo)'
export const DEMO_BASE_URL = '/demo/atlas/'
export const DEMO_SPEC_FILE = 'Atlas-Rover-Requirements-v1.2.pdf'
export const DEMO_REVISED_SPEC_URL = `${DEMO_BASE_URL}v2/${DEMO_SPEC_FILE}`
export const DEMO_QUESTION = 'What is the main bus voltage?'
export const DEMO_VOLTAGE_ALERT_TITLE = 'Main power bus: 12 V in design review vs 24 V required'

/**
 * The sample hierarchy. The main workspace keeps all ten files (questions and Radar only look inside one workspace,
 * so moving files down would break the six alerts). Sub-workspaces hold copies of the files that part of the team needs.
 */
export type DemoBranch = { name: string; files: string[]; children?: DemoBranch[] }
export const DEMO_BRANCHES: DemoBranch[] = [
  { name: 'Power & Drive', files: ['Atlas-BOM-v0.4.xlsx', 'Halden-MD-300-Datasheet-Excerpt.pdf'], children: [{ name: 'Battery', files: ['Atlas-Battery-Test-Plan.docx'] }] },
  { name: 'Controls & Comms', files: ['Atlas-Interface-Control-Document.pdf', 'Atlas-Integration-Test-Procedure.docx'] },
  { name: 'Thermal & Mechanical', files: ['Atlas-Thermal-Analysis-Memo.docx', 'Atlas-Email-Thread-Mass-and-Enclosure.pdf'] },
]

const c = (key: string, type: DemoClaimType, subject: string, attribute: string, value: string, unit: string | null, status: DemoClaimStatus, affected_systems: string[], evidence_excerpt: string, confidence = 0.9): DemoClaim =>
  ({ key, type, subject, attribute, value, unit, status, affected_systems, evidence_excerpt, confidence })

const POWER = ['Power', 'Drive']
const NET = ['Controls', 'Communications']
const ENV = ['Thermal', 'Mechanical']
const MECH = ['Mechanical']

export const DEMO_SOURCES: DemoSource[] = [
  {
    file: DEMO_SPEC_FILE,
    summary: 'Approved system requirements for the Atlas inspection rover (ATL-SYS-001 v1.2). It baselines a 24 V bus at 15 A continuous, 500 kbit/s CAN, -20 to 60 °C, IP54 and 18 kg, and marks the 4 h runtime as an assumption.',
    claims: [
      c('spec-voltage', 'requirement', 'Main power bus', 'nominal voltage', '24', 'V', 'approved', POWER, 'The main power bus shall operate at 24 V nominal.', 0.98),
      c('spec-current', 'requirement', 'Main power bus', 'maximum continuous current', '15', 'A', 'approved', POWER, 'The drive system shall support a maximum continuous bus current of 15 A.', 0.97),
      c('spec-runtime', 'assumption', 'Battery runtime', 'continuous operation', '4', 'h', 'unknown', ['Power'], 'The battery pack shall provide at least 4 hours of continuous operation', 0.85),
      c('spec-can', 'interface', 'CAN bus', 'bit rate', '500', 'kbit/s', 'approved', NET, 'All internal controllers shall communicate over CAN bus at 500 kbit/s.', 0.98),
      c('spec-wifi', 'interface', 'Wi-Fi telemetry', 'frequency band', '5', 'GHz', 'approved', NET, 'Telemetry shall be sent to the base station over Wi-Fi 5 GHz.', 0.96),
      c('spec-temp', 'constraint', 'Operating temperature', 'ambient range', '-20 to 60', '°C', 'approved', ENV, 'The rover shall operate across an ambient temperature range of -20 °C to 60 °C.', 0.98),
      c('spec-ip', 'requirement', 'Enclosure', 'ingress protection rating', 'IP54', null, 'approved', MECH, 'The electronics enclosure shall be rated IP54.', 0.97),
      c('spec-mass', 'constraint', 'Vehicle mass', 'maximum mass', '18', 'kg', 'approved', MECH, 'Maximum vehicle mass is 18 kg.', 0.97),
    ],
  },
  {
    file: 'Atlas-Design-Review.pptx',
    summary: 'Preliminary design review deck. It selects a 12 V bus with the MD-300 driver, a 10 A current budget, 1 Mbit/s CAN and an IP65 enclosure, and assumes 6 h of runtime.',
    claims: [
      c('deck-voltage', 'decision', 'Main power bus', 'nominal voltage', '12', 'V', 'preferred', POWER, 'Decision: main bus runs at 12 V from a 3S pack', 0.96),
      c('deck-current', 'constraint', 'Main power bus', 'peak current budget', '10', 'A', 'preferred', POWER, 'Peak bus current budgeted at 10 A', 0.92),
      c('deck-driver', 'decision', 'Motor driver MD-300', 'selection', 'selected for both drive motors', null, 'preferred', ['Drive'], 'Motor driver MD-300 selected for both drive motors', 0.93),
      c('deck-can', 'interface', 'CAN bus', 'bit rate', '1', 'Mbit/s', 'preferred', NET, 'Decision: CAN bus at 1 Mbit/s between controllers', 0.96),
      c('deck-wifi', 'interface', 'Wi-Fi telemetry', 'frequency band', '5', 'GHz', 'preferred', NET, 'Wi-Fi 5 GHz for telemetry', 0.93),
      c('deck-ip', 'decision', 'Enclosure', 'ingress protection rating', 'IP65', null, 'preferred', MECH, 'Decision: enclosure rated IP65', 0.95),
      c('deck-mass', 'constraint', 'Vehicle mass', 'current estimate', '18', 'kg', 'unknown', MECH, 'current vehicle estimate is 18 kg including battery, mast and sensors', 0.88),
      c('deck-runtime', 'assumption', 'Battery runtime', 'continuous operation', '6', 'h', 'proposed', ['Power'], 'Assume 6 hours of runtime on one charge', 0.92),
    ],
  },
  {
    file: 'Atlas-BOM-v0.4.xlsx',
    summary: 'Working bill of materials v0.4, not yet approved. The motor driver, drive motors, battery pack and power distribution board are all selected for 12 V.',
    claims: [
      c('bom-driver-voltage', 'constraint', 'Motor driver MD-300', 'rated supply voltage', '12', 'V', 'proposed', POWER, 'Col 2: Motor driver MD-300 | Col 3: Dual-channel brushed DC motor driver, 2 channels | Col 4: 2 | Col 5: 12'),
      c('bom-driver-current', 'constraint', 'Motor driver MD-300', 'maximum current', '10', 'A', 'proposed', POWER, 'Col 4: 2 | Col 5: 12 | Col 6: 10 | Col 7: 184'),
      c('bom-driver-qty', 'requirement', 'Motor driver MD-300', 'quantity per assembly', '2', null, 'proposed', ['Drive'], 'Motor driver MD-300 | Col 3: Dual-channel brushed DC motor driver, 2 channels | Col 4: 2', 0.88),
      c('bom-motor', 'constraint', 'Drive motor DM-45', 'rated supply voltage', '12', 'V', 'proposed', POWER, 'Col 11: Rated 12 V nominal.', 0.88),
      c('bom-pack', 'decision', 'Battery pack BP-3S', 'nominal voltage', '12', 'V', 'proposed', ['Power'], '3-series Li-ion pack with protection, 12 V nominal'),
      c('bom-pdb', 'constraint', 'Power distribution board PDB-2', 'fused bus voltage', '12', 'V', 'proposed', ['Power'], 'Fuse set for 12 V bus', 0.86),
      c('bom-transceiver', 'constraint', 'CAN transceiver CT-1050', 'maximum bit rate', '1', 'Mbit/s', 'unknown', NET, 'Rated to 1 Mbit/s; legacy sensor nodes limited to 500 kbit/s in firmware.', 0.85),
    ],
  },
  {
    file: 'Atlas-Interface-Control-Document.pdf',
    summary: 'Released interface control document (ATL-ICD-001 rev B). It runs the CAN bus at 500 kbit/s with 41 percent worst-case load and uses 5 GHz Wi-Fi for telemetry.',
    claims: [
      c('icd-can', 'interface', 'CAN bus', 'bit rate', '500', 'kbit/s', 'approved', NET, 'The bus runs at 500 kbit/s, which is the rate approved in', 0.97),
      c('icd-termination', 'interface', 'CAN bus', 'termination', '120', 'ohm', 'approved', NET, 'The bus is terminated with 120 ohm', 0.9),
      c('icd-load', 'interface', 'CAN bus', 'worst-case load', '41', 'percent', 'unknown', NET, 'Hz, is 41 percent.', 0.82),
      c('icd-harness', 'assumption', 'CAN bus', 'harness length', '4', 'm', 'unknown', NET, 'The analysis assumes a harness length of 4 m', 0.8),
      c('icd-wifi', 'interface', 'Wi-Fi telemetry', 'frequency band', '5', 'GHz', 'approved', NET, 'Telemetry to the base station uses Wi-Fi in the 5 GHz band', 0.95),
      c('icd-video', 'interface', 'Video stream', 'format', 'H.264 720p at 15 frames per second', null, 'approved', NET, 'Video is encoded as H.264 at 720p and 15', 0.85),
    ],
  },
  {
    file: 'Atlas-Weekly-Sync-Notes.docx',
    summary: 'Weekly sync notes from 10 March. The team narrows the operating range to -10 to 50 °C, keeps CAN at 500 kbit/s, and records that runtime has not been measured.',
    claims: [
      c('sync-temp', 'decision', 'Operating temperature', 'ambient range', '-10 to 50', '°C', 'preferred', ENV, 'the team agreed the operating temperature range is -10 °C to 50 °C', 0.94),
      c('sync-can', 'decision', 'CAN bus', 'bit rate', '500', 'kbit/s', 'preferred', NET, 'CAN bus stays at 500 kbit/s because the legacy sensor nodes cannot run faster.', 0.95),
      c('sync-mass', 'constraint', 'Vehicle mass', 'mass budget', '18', 'kg', 'unknown', MECH, 'the mass budget is currently 18 kg and holding', 0.9),
      c('sync-runtime', 'constraint', 'Battery runtime', 'measurement status', 'not measured', null, 'unknown', ['Power'], 'The battery discharge test is planned for next month, and runtime has not been measured.', 0.92),
      c('sync-driver', 'constraint', 'Motor driver MD-300', 'lead time', '6', 'weeks', 'unknown', ['Drive'], 'the MD-300 is still backordered with a six-week lead time', 0.88),
      c('sync-wifi', 'interface', 'Wi-Fi telemetry', 'frequency band', '5', 'GHz', 'unknown', NET, 'Telemetry will continue to use Wi-Fi 5 GHz', 0.88),
    ],
  },
  {
    file: 'Atlas-Thermal-Analysis-Memo.docx',
    summary: 'Draft thermal analysis of the enclosure and drive train. It designs for -10 to 50 °C and assumes IP54 sealing; the battery pack has the smallest margin.',
    claims: [
      c('thermal-temp', 'assumption', 'Operating temperature', 'ambient range', '-10 to 50', '°C', 'proposed', ENV, 'Ambient range used for the design case: -10 °C to 50 °C', 0.92),
      c('thermal-ip', 'assumption', 'Enclosure', 'ingress protection rating', 'IP54', null, 'proposed', ENV, 'Sealing level assumed for gasket selection: IP54', 0.9),
      c('thermal-driver-load', 'assumption', 'Motor driver MD-300', 'self-heating load', '14', 'W', 'unknown', ['Thermal'], 'motor drivers 14 W, controller 6 W', 0.8),
      c('thermal-driver-temp', 'constraint', 'Motor driver MD-300', 'predicted case temperature', '71', '°C', 'unknown', ['Thermal'], 'the predicted case temperature of the motor driver is 71 °C against a limit of 85 °C', 0.85),
      c('thermal-pack', 'constraint', 'Battery pack BP-3S', 'predicted case temperature', '52', '°C', 'unknown', ['Thermal', 'Power'], 'with a predicted 52 °C against a pack limit of 60 °C', 0.85),
      c('thermal-mass', 'constraint', 'Vehicle mass', 'mass budget', '18', 'kg', 'unknown', MECH, 'consistent with the overall mass budget of 18 kg', 0.85),
    ],
  },
  {
    file: 'Atlas-Battery-Test-Plan.docx',
    summary: 'Draft battery discharge test plan, not yet executed. No runtime has been measured; both the 4 h and 6 h figures are assumptions.',
    claims: [
      c('battery-status', 'constraint', 'Battery runtime', 'measurement status', 'no discharge test executed', null, 'unknown', ['Power'], 'No battery discharge test has been executed.', 0.95),
      c('battery-figures', 'assumption', 'Battery runtime', 'basis of quoted figures', '4 h and 6 h are both assumptions', null, 'unknown', ['Power'], 'six hours in the design review slides are both assumptions', 0.9),
      c('battery-reserve', 'requirement', 'Battery runtime', 'reserve limit', '20', 'percent', 'proposed', ['Power'], 'Compute usable runtime to the 20 percent reserve limit.', 0.82),
      c('battery-soak', 'requirement', 'Battery discharge test', 'soak temperature', '25', '°C', 'proposed', ['Test'], 'Charge the pack to full and soak at 25 °C for two hours.', 0.8),
      c('battery-rig', 'constraint', 'Drive test rig', 'build status', 'not built', null, 'unknown', ['Test'], 'The rover has not been built, the pack has not been delivered', 0.82),
    ],
  },
  {
    file: 'Atlas-Integration-Test-Procedure.docx',
    summary: 'Released bench integration procedure. It restates 18 kg mass, 5 GHz Wi-Fi, 0.65 m stowed height and a 5 s stop on telemetry loss.',
    claims: [
      c('itp-mass', 'requirement', 'Vehicle mass', 'maximum mass', '18', 'kg', 'approved', MECH, 'Weigh the rover on the calibrated scale and record the mass. Compare with 18 kg.', 0.92),
      c('itp-height', 'requirement', 'Vehicle height', 'maximum with mast stowed', '0.65', 'm', 'approved', MECH, 'Verify mast stows below 0.65 m.', 0.9),
      c('itp-wifi', 'requirement', 'Wi-Fi telemetry', 'frequency band', '5', 'GHz', 'approved', NET, 'Associate the rover with the test access point on the 5 GHz band', 0.9),
      c('itp-stop', 'requirement', 'Wi-Fi telemetry', 'stop time after link loss', '5', 's', 'approved', NET, 'Pull the access point power and verify that the rover stops within five seconds.', 0.88),
      c('itp-video', 'requirement', 'Video stream', 'resolution', '720p', null, 'approved', NET, 'confirm that video is streaming at 720p', 0.82),
    ],
  },
  {
    file: 'Atlas-Email-Thread-Mass-and-Enclosure.pdf',
    summary: 'Email thread on the mass budget and enclosure finish. It retires an early 20 kg figure and confirms the 18 kg target.',
    claims: [
      c('email-mass-old', 'constraint', 'Vehicle mass', 'early estimate', '20', 'kg', 'superseded', MECH, 'Early numbers put the vehicle at 20 kg with the first-pass battery.', 0.9),
      c('email-mass', 'decision', 'Vehicle mass', 'target mass', '18', 'kg', 'approved', MECH, 'Mass target of 18 kg is confirmed.', 0.92),
      c('email-spreader', 'constraint', 'Thermal spreader', 'added mass', '150', 'g', 'unknown', ENV, 'The thermal spreader adds about 150 g.', 0.8),
      c('email-mockup', 'constraint', 'Vehicle mockup', 'measured mass', '17.6', 'kg', 'unknown', MECH, 'Weighed the mockup with dummy battery: 17.6 kg.', 0.85),
      c('email-finish', 'decision', 'Enclosure', 'surface finish', 'bare aluminium, powder coat on lid', null, 'proposed', MECH, 'I propose bare aluminium with powder coat only on the lid.', 0.78),
    ],
  },
  {
    file: 'Halden-MD-300-Datasheet-Excerpt.pdf',
    summary: 'Supplier datasheet excerpt for the MD-300 motor driver. It is a 12 V part: 9 to 16 V operating, 18 V absolute maximum and 10 A total continuous current.',
    claims: [
      c('ds-supply', 'constraint', 'Motor driver MD-300', 'operating supply voltage', '9 to 16', 'V', 'unknown', POWER, 'Supply voltage (operating)  9  12  16  V', 0.96),
      c('ds-absmax', 'constraint', 'Motor driver MD-300', 'absolute maximum supply voltage', '18', 'V', 'unknown', POWER, 'Supply voltage (absolute maximum)  -  -  18  V', 0.96),
      c('ds-channel', 'constraint', 'Motor driver MD-300', 'continuous current per channel', '5', 'A', 'unknown', POWER, 'Continuous current per channel  -  -  5  A', 0.94),
      c('ds-total', 'constraint', 'Motor driver MD-300', 'maximum current', '10', 'A', 'unknown', POWER, 'Total continuous current  -  -  10  A', 0.95),
      c('ds-ambient', 'constraint', 'Motor driver MD-300', 'operating ambient', '-20 to 70', '°C', 'unknown', ['Thermal'], 'Operating ambient  -20  -  70  °C', 0.92),
      c('ds-can', 'interface', 'Motor driver MD-300', 'maximum CAN interface rate', '1', 'Mbit/s', 'unknown', NET, 'CAN interface rate  -  -  1  Mbit/s', 0.9),
    ],
  },
]

export const DEMO_ALERTS: DemoAlert[] = [
  {
    new_claim: 'deck-voltage', related_claim: 'spec-voltage', alert_type: 'possible_conflict', severity: 'high',
    title: DEMO_VOLTAGE_ALERT_TITLE,
    summary: 'Possible conflict. Atlas-Rover-Requirements-v1.2.pdf (approved) says “The main power bus shall operate at 24 V nominal.” Atlas-Design-Review.pptx says “main bus runs at 12 V from a 3S pack”. The BOM and the MD-300 datasheet (9 to 16 V, 18 V absolute maximum) also point to 12 V parts. Consider reviewing before ordering.',
    affected_systems: POWER,
  },
  {
    new_claim: 'deck-current', related_claim: 'spec-current', alert_type: 'possible_conflict', severity: 'high',
    title: 'Main power bus current: 10 A budget vs 15 A required',
    summary: 'Possible conflict. Atlas-Rover-Requirements-v1.2.pdf requires “a maximum continuous bus current of 15 A”. Atlas-Design-Review.pptx says “Peak bus current budgeted at 10 A”, matching the MD-300 total continuous rating of 10 A in the BOM and datasheet.',
    affected_systems: POWER,
  },
  {
    new_claim: 'deck-can', related_claim: 'spec-can', alert_type: 'interface_mismatch', severity: 'high',
    title: 'CAN bus bit rate: 1 Mbit/s vs 500 kbit/s',
    summary: 'Interface mismatch. Atlas-Rover-Requirements-v1.2.pdf says controllers “shall communicate over CAN bus at 500 kbit/s”. Atlas-Design-Review.pptx says “CAN bus at 1 Mbit/s between controllers”. The ICD and sync notes also say 500 kbit/s, citing legacy sensor nodes.',
    affected_systems: NET,
  },
  {
    new_claim: 'sync-temp', related_claim: 'spec-temp', alert_type: 'changed_constraint', severity: 'medium',
    title: 'Operating temperature: -10 to 50 °C vs -20 to 60 °C',
    summary: 'The limit appears to have changed. Atlas-Rover-Requirements-v1.2.pdf requires “-20 °C to 60 °C”. Atlas-Weekly-Sync-Notes.docx records agreement on “-10 °C to 50 °C”, and the thermal memo designs to that narrower range. Consider reviewing whether a change request was approved.',
    affected_systems: ENV,
  },
  {
    new_claim: 'deck-ip', related_claim: 'spec-ip', alert_type: 'possible_conflict', severity: 'low',
    title: 'Enclosure rating: IP65 vs IP54',
    summary: 'Possible conflict. Atlas-Rover-Requirements-v1.2.pdf says “The electronics enclosure shall be rated IP54.” Atlas-Design-Review.pptx says “enclosure rated IP65”. The thermal memo still assumes IP54, so the cooling approach may be affected.',
    affected_systems: ENV,
  },
  {
    new_claim: 'deck-runtime', related_claim: null, alert_type: 'unsupported_assumption', severity: 'medium',
    title: 'Battery runtime of 6 h has no supporting test data',
    summary: 'Supporting evidence was not found. Atlas-Design-Review.pptx says “Assume 6 hours of runtime on one charge”. The sync notes and battery test plan say runtime has not been measured, and the requirements treat 4 h as an assumption.',
    affected_systems: ['Power'],
  },
]
