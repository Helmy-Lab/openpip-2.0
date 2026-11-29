# 3D network view: decisions to review

Branch `feature/3d-network`. Every call made while building the 3D view and
the features ported from the Interactome Orrery prototype
(`docs/reference/interactome-orrery.html`), so they can be reviewed in one
place. Each entry says what was decided, why, and what changing it would take.

Status: **open** (waiting on a decision) · **decided** (made, revisit if you
disagree) · **done** (a follow-up that was then built).

---

## Open questions

### Unscored interactions in the score histogram — open
The brief says a missing score counts as 0, as the score filter treats it, so
the Summary histogram puts unscored interactions in the 0.00–0.25 bar. For BAD
that is 29 of 34 interactions, all of them unscored (checked against the API):
it reads as "low confidence" when it means "no score".
**Option:** a separate "No score" bar. Small change in `scoreBreakdown.ts`.

### Protein Info's Mol* viewer is green, not coloured by pLDDT — open
On the search page's Protein Info tab the AlphaFold model renders in plain
green; the Proteins page colours the same model by pLDDT. Seen in screenshots
before this branch, so it predates it. Not investigated yet.

### Tissue category labels use the loaded values as they are — open
Phase 4's Human Protein Atlas labels (tissue enriched, group enriched, …) use
HPA's thresholds (detected at ≥ 1, four-fold for enrichment) on whatever
`tissue_expression_array` holds. HPA defines them on nTPM; if the datasets
carry another unit, the labels would mislead. Decided to use the data as it is
for now; to confirm the unit with Dr. Helmy.

---

## Phase 1: the 3D view

### Branch base — decided
Branched from `fix/2026-11-14-fixes`, not `main`: the gear (SettingsDropdown)
the brief builds on exists only there (`0c5cd93`). Merge that branch first, or
this one carries its commit.

### Proteins with no score sit on the 0.00 ring — decided
Radius = R0 + (1 − score) × SPAN on a fixed 0–1 scale; a null score is 0, as
the 2D filter treats it (`score ?? 0`). Mention in the PR.

### Placement uses the whole loaded result, not the filtered part — decided
The first version laid out only what passed the filters, so picking a tissue
re-dealt every angle and the whole picture moved. Positions, the height scale
and the framing now come from the full result; filters only remove things.

### Proteins with no link to the centre — decided
They sit just outside the 0.00 ring at the angle of their strongest
already-placed neighbour, resolved in passes so chains of them work; several
at one angle step outward instead of stacking. Any with no placed neighbour
continue the golden-angle sequence there.

### A protein's score is its best link to the centre — decided
When a protein has several interactions with the centre, the highest score
sets its radius.

### Several query proteins — decided
Centred on the first; a "Centred on" chip switcher appears under the toggle
(3D only, two or more queries). The tooltip's co-expression line compares
with the same centred query.

### 2D stays mounted (hidden) while 3D shows — decided
Cola layouts are random, so unmounting would lose the 2D picture and any
dragged nodes. It also keeps the sidebar's 2D image export working. The 3D
view registers its own export while it is up.

### AlphaFold / PDB choice lives in the search store — decided
The brief asked to lift it out of the Protein Info tab for the globe. The node
panel had its own copy too; all three now share it, per protein (any other
protein starts on AlphaFold).

### Search-page filtering is memoised — decided
The page re-filtered the whole result on every store change (a highlight, a
tab), which would have rebuilt the 3D scene each time. Same output.

### Hard-coded 2D legend strings moved into the text system — decided
"Query node", "Interactor" and the two tissue lines; same wording, now
admin-editable and shared by both legends.

### Palette default for Literature — decided
`DEFAULT_PALETTE` said `#ff9900`, the canvas `#0ea5e9`. The shared palette hook
keeps the canvas value, so nothing on screen changed.

### Height axis kept, Off by default — decided
`bug-fixes.txt` said "for 3d, no z-axis"; the choice was to keep Height as the
brief describes, Off by default, so nothing about height is drawn unless asked.

### Gear settings not saved in shared views — decided
Only `canvasView` goes into saved/shared/public views and the URL (as the brief
asks). Height mode, rings, camera preset and the centred query reset with each
search. Adding them to `ViewState` is a one-line change each.

### Toggle position on narrow canvases — decided
Under 600 px the legend reaches the centre, so the 2D | 3D switch moves next
to the fullscreen button.

### Esc in fullscreen — decided
The browser always leaves fullscreen on Esc; with a globe open, Esc both
closes it and leaves fullscreen. Agreed as acceptable.

### Selection sync into 2D — decided
A protein selected outside Cytoscape (in 3D, or from a shared-partner chip)
is selected in 2D too. A tap in 2D, and closing a panel, behave as before.

### WebGL 2 unavailable or the 3D chunk fails — decided
No WebGL 2: the 3D option is disabled with the reason as its tooltip, and
`?view=3d` falls back to 2D (the URL keeps the choice for a capable browser).
A failed chunk shows a notice; choosing 3D again retries.

---

## Globe

### Look follows the prototype — decided
A faint clear-coated glass shell, a rim tinted with the node's colour
(additive glow on dark canvases, a darker tint on light ones) and three rings.
This overrides the brief's "nothing glows", by request.

### Dragging turns the globe, not the camera — decided
While a globe is open, a drag turns the globe (its rings and backbone); the
network and camera stay put. Scrolling still zooms; panning is off.

### Nodes near an open globe — done
Nodes between the camera and the globe fade to a faint ghost and cannot be
clicked; the rest of the network dims as 2D dims.

### Self-interactions — done
Drawn as a loop standing in the plane the preset cameras face, so they read
as loops rather than edge-on spikes.

### Label priority — done
The hovered and selected node's name wins any label collision.

### PDB backbone in the globe — decided
Drawn in a neutral colour, every chain of the first model. A very large PDB
entry (a big complex) is drawn whole.

---

## Fixes made along the way

### RCSB lookup returned 400 for every protein — done (`6a0e40b`)
RCSB stopped allowing text search on `…uniprot_ids`, so the PDB option was
disabled everywhere on the live site. Now searches
`…reference_sequence_identifiers.database_accession`; a test pins the field.

### Console error on every node click — done (`c996a06`)
`ResultTablePanel` set the store's tab during render. Now after render.

---

## Phase 2: interaction details and Summary

### "Expressed" means passing the tissue filter — decided
Co-expression reuses `passesTossueFilter` and `TISSUE_THRESHOLD` (now
exported), so it can never disagree with what the tissue filter keeps.
M = tissues with a value for both proteins.

### Shared terms come from the enrichment the tables already run — decided
The enrichment data does carry per-gene term membership, so shared GO,
Reactome and CORUM terms were added without a new request: the edge panel
builds the same gene list and hits the same cached query.

### Histogram counts — decided
"Hidden" means hidden by the minimum score alone: every other filter is
applied first, and an interaction hidden for another reason (a removed
protein) counts in neither column.

### Shared-partner chips select like a node click — decided
Including the highlight of the node's links, in whichever view is up.

---

## Phase 3: sequence, structure and PAE

### Tracks only for the AlphaFold model — decided
pLDDT exists only for predicted models, and PDB residue numbering differs
from UniProt's, so features would land on the wrong residues. With PDB
selected, a one-line note says so instead.

### pLDDT per residue from the model file — decided
Read from the B-factor column of the same mmCIF Mol* shows, via the Cα reader
the globe already uses: one fetch serves the tracks, contacts and the globe.

### PAE plot beside the structure — decided
The 3D | PAE switch stays, but in PAE view the plot sits beside the viewer
instead of replacing it, so a dragged box can light the structure. AlphaFold's
PAE picture remains the fallback while the matrix loads or if it fails.

### PAE matrix fetch — decided
A new request for `paeDocUrl` (approved). Several MB for long proteins, so it
is fetched only when the PAE view is opened, and cached for a day.

### One selection at a time — decided
A selection on the tracks clears the PAE box and vice versa, so the viewer
never shows two at once.

### Contacts — decided
Cα within 8 Å and at least three positions apart, same chain; painted
magenta (`#d946ef`) in the viewer.

### Feature colours — decided
Fixed categorical colours per feature type (domain, region, disordered, motif,
binding site, active site), like the pLDDT bands: data colours, not theme
colours.
