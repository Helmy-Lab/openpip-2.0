import type { PluginContext } from 'molstar/lib/mol-plugin/context'
import type { Structure, StructureElement } from 'molstar/lib/mol-model/structure'
import type { EmptyLoci } from 'molstar/lib/mol-model/loci'

/** A stretch of residues by label_seq_id (UniProt numbering for AlphaFold models). */
export interface ResidueRange {
  start: number
  end: number
}

/**
 * What the sequence tracks, the PAE plot and the 3D globe can ask of the Mol*
 * viewer. Every call replaces what the same kind of call did before; null or
 * an empty list clears it.
 */
export interface StructureViewerHandle {
  /** A light, passing mark: what the pointer is over. */
  highlight(ranges: ResidueRange[] | null): void
  /** Mol*'s selection colour on these residues. */
  select(ranges: ResidueRange[] | null): void
  /** Turn and zoom the camera onto these residues. */
  focus(ranges: ResidueRange[]): void
  /** Keep these residues solid and fade the rest of the model. */
  emphasise(ranges: ResidueRange[] | null): void
  /** Paint these residues in the contact colour, over the model's own colours. */
  paint(ranges: ResidueRange[] | null): void
  /** Undo all of the above. */
  clear(): void
}

/** Residues painted as contacts of the selected one. */
export const CONTACT_COLOR = 0xd946ef
/** How far the rest of the model fades while a feature is emphasised. */
const FADE = 0.75

async function loci(
  structure: Structure,
  ranges: ResidueRange[],
  invert = false
): Promise<StructureElement.Loci | EmptyLoci> {
  const [{ MolScriptBuilder: MS }, { Script }, { StructureSelection }] = await Promise.all([
    import('molstar/lib/mol-script/language/builder'),
    import('molstar/lib/mol-script/script'),
    import('molstar/lib/mol-model/structure'),
  ])
  const seq = MS.struct.atomProperty.macromolecular.label_seq_id()
  const inAny = MS.core.logic.or(ranges.map((r) => MS.core.rel.inRange([seq, r.start, r.end])))
  const expr = MS.struct.generator.atomGroups({ 'residue-test': invert ? MS.core.logic.not([inAny]) : inAny })
  return StructureSelection.toLociWithSourceUnits(Script.getStructureSelection(expr, structure))
}

function current(plugin: PluginContext) {
  const s = plugin.managers.structure.hierarchy.current.structures[0]
  return s?.cell.obj?.data ? { structure: s.cell.obj.data, components: s.components } : null
}

/**
 * The handle for one Mol* plugin. Calls run one after another, so a quick
 * run of hovers can never land out of order.
 */
export function viewerHandle(getPlugin: () => PluginContext | null): StructureViewerHandle {
  let queue: Promise<unknown> = Promise.resolve()
  const run = (task: (plugin: PluginContext) => Promise<unknown> | void) => {
    queue = queue
      .then(() => {
        const plugin = getPlugin()
        return plugin ? task(plugin) : undefined
      })
      // A structure swapped out mid-call is not worth surfacing.
      .catch(() => undefined)
  }
  const empty = (ranges: ResidueRange[] | null): ranges is null => !ranges || ranges.length === 0

  return {
    highlight: (ranges) =>
      run(async (plugin) => {
        const cur = current(plugin)
        if (empty(ranges) || !cur) return plugin.managers.interactivity.lociHighlights.clearHighlights()
        plugin.managers.interactivity.lociHighlights.highlightOnly({ loci: await loci(cur.structure, ranges) })
      }),
    select: (ranges) =>
      run(async (plugin) => {
        const cur = current(plugin)
        if (empty(ranges) || !cur) return plugin.managers.interactivity.lociSelects.deselectAll()
        plugin.managers.interactivity.lociSelects.selectOnly({ loci: await loci(cur.structure, ranges) })
      }),
    focus: (ranges) =>
      run(async (plugin) => {
        const cur = current(plugin)
        if (empty(ranges) || !cur) return
        plugin.managers.camera.focusLoci(await loci(cur.structure, ranges))
      }),
    emphasise: (ranges) =>
      run(async (plugin) => {
        const cur = current(plugin)
        if (!cur) return
        const { clearStructureTransparency, setStructureTransparency } = await import(
          'molstar/lib/mol-plugin-state/helpers/structure-transparency'
        )
        await clearStructureTransparency(plugin, cur.components)
        if (!empty(ranges)) {
          await setStructureTransparency(plugin, cur.components, FADE, (s) => loci(s, ranges, true))
        }
      }),
    paint: (ranges) =>
      run(async (plugin) => {
        const cur = current(plugin)
        if (!cur) return
        const [{ clearStructureOverpaint, setStructureOverpaint }, { Color }] = await Promise.all([
          import('molstar/lib/mol-plugin-state/helpers/structure-overpaint'),
          import('molstar/lib/mol-util/color'),
        ])
        await clearStructureOverpaint(plugin, cur.components)
        if (!empty(ranges)) {
          await setStructureOverpaint(plugin, cur.components, Color(CONTACT_COLOR), (s) => loci(s, ranges))
        }
      }),
    clear: () =>
      run(async (plugin) => {
        plugin.managers.interactivity.lociHighlights.clearHighlights()
        plugin.managers.interactivity.lociSelects.deselectAll()
        const cur = current(plugin)
        if (!cur) return
        const [{ clearStructureTransparency }, { clearStructureOverpaint }] = await Promise.all([
          import('molstar/lib/mol-plugin-state/helpers/structure-transparency'),
          import('molstar/lib/mol-plugin-state/helpers/structure-overpaint'),
        ])
        await clearStructureTransparency(plugin, cur.components)
        await clearStructureOverpaint(plugin, cur.components)
      }),
  }
}
