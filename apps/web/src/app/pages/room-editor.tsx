import { type Art, loadImages, loadRoom } from '@agents-coworkers/engine';
import { type PropDef, type RoomDef, SPOT_ROLES, type SpotRole } from '@agents-coworkers/protocol';
import { useMutation, useQuery, useQueryClient } from '@tanstack/preact-query';
import type { Texture } from 'pixi.js';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useRoute } from 'preact-iso';
import { ApiError, api, explain } from '../../api';
import { useKey } from '../../keys';
import { Button, Card, Confirm, Field, Problems, toast } from '../../ui';
import { roomChoices } from '../components/refs';
import { Failure, Loading, NotAllowed, SignedOut } from '../components/status';
import { keys, useArt, useMe, usePacks } from '../queries';
import { RoomCanvas } from '../room/canvas';
import { add, freeId, History, type Item, moveTo, problemsOf, remove, updateProp } from '../room/model';

const FREE_ROLES = SPOT_ROLES.filter((r) => r !== 'seat');
const HASH = /^[a-f0-9]{64}$/;

export default function RoomEditor() {
  const { params } = useRoute();
  const slug = params.slug!;
  const me = useMe();
  const office = useQuery({ queryKey: keys.office(slug), queryFn: () => api.office(slug) });
  const rooms = useQuery({ queryKey: keys.rooms(slug), queryFn: () => api.rooms(slug) });
  const art = useArt();
  const [editing, setEditing] = useState<string | null>(null);

  if (me.data === null) return <SignedOut />;
  if (office.isError) return <Failure error={office.error} />;
  if (!office.data || !rooms.data || !art.data) return <Loading />;
  if (office.data.viewer !== 'owner' && office.data.viewer !== 'admin')
    return <NotAllowed what="edit this office's rooms" />;

  const current = editing ?? rooms.data[0]?.id ?? null;
  return (
    <div class="editor-page stack">
      <div class="spread">
        <h1 style={{ margin: 0 }}>Rooms of {office.data.name}</h1>
        <a href={`/${slug}/settings`}>Back to the settings</a>
      </div>
      <RoomPicker slug={slug} current={current} onPick={setEditing} />
      {current ? (
        <Editor
          key={current}
          slug={slug}
          id={current}
          art={art.data}
          inUse={office.data.settings.room === `@${current}`}
        />
      ) : (
        <p class="muted">This office has no rooms of its own yet. Start one from a room above.</p>
      )}
    </div>
  );
}

function RoomPicker(props: { slug: string; current: string | null; onPick: (id: string) => void }) {
  const client = useQueryClient();
  const packs = usePacks();
  const rooms = useQuery({ queryKey: keys.rooms(props.slug), queryFn: () => api.rooms(props.slug) });
  const [from, setFrom] = useState('default/office');
  const copy = useMutation({
    mutationFn: async () => {
      const found = await loadRoom(from, { packs: '/packs', office: `/api/offices/${props.slug}` });
      if (!('def' in found)) throw new Error(found.problems.join('; '));
      const taken = (rooms.data ?? []).map((r) => r.id);
      // Pictures of a pack room live in the pack; an office's own room can only use uploaded ones.
      const props_ = found.def.props.filter((p) => !p.src || HASH.test(p.src));
      const dropped = found.def.props.length - props_.length;
      const room: RoomDef = { ...found.def, id: freeId(found.def.id, taken), version: 1, props: props_ };
      const info = await api.createRoom(props.slug, room);
      return { info, dropped };
    },
    onSuccess: ({ info, dropped }) => {
      void client.invalidateQueries({ queryKey: keys.rooms(props.slug) });
      props.onPick(info.id);
      toast(dropped > 0 ? `Copied; ${dropped} pack pictures left out: upload your own` : 'Copied: now make it yours');
    },
    onError: (e) => toast(e instanceof ApiError ? explain(e) : String(e instanceof Error ? e.message : e), 6000),
  });

  return (
    <div class="row">
      {(rooms.data ?? []).map((r) => (
        <Button key={r.id} kind={r.id === props.current ? 'primary' : undefined} onClick={() => props.onPick(r.id)}>
          {r.name}
        </Button>
      ))}
      <span class="muted" style={{ marginLeft: 'auto' }}>
        New room from
      </span>
      <select value={from} onChange={(e) => setFrom(e.currentTarget.value)} aria-label="Room to start from">
        {roomChoices(packs.data ?? [], rooms.data ?? []).map((c) => (
          <option key={c.ref} value={c.ref}>
            {c.label}
          </option>
        ))}
      </select>
      <Button onClick={() => copy.mutate()} disabled={copy.isPending}>
        Copy
      </Button>
    </div>
  );
}

function Editor(props: { slug: string; id: string; art: Art; inUse: boolean }) {
  const { slug, id, art } = props;
  const client = useQueryClient();
  const loaded = useQuery({ queryKey: ['office', slug, 'room', id], queryFn: () => api.room(slug, id) });
  const assets = useQuery({ queryKey: keys.assets(slug), queryFn: () => api.assets(slug) });
  const [def, setDef] = useState<RoomDef | null>(null);
  const [saved, setSaved] = useState<RoomDef | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const [grid, setGrid] = useState(1);
  const [layoutProblems, setLayoutProblems] = useState<string[]>([]);
  const [images, setImages] = useState<ReadonlyMap<string, Texture>>(new Map());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const history = useMemo(() => new History(), []);
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<RoomCanvas | null>(null);
  const latest = useRef<RoomDef | null>(null);
  latest.current = def;

  useEffect(() => {
    if (loaded.data && !def) {
      setDef(loaded.data);
      setSaved(loaded.data);
    }
  }, [loaded.data]);

  const srcs = useMemo(() => (def?.props ?? []).flatMap((p) => (p.src ? [p.src] : [])).join(','), [def]);
  useEffect(() => {
    if (!srcs) return;
    void loadImages(srcs.split(','), (src) => `/api/offices/${slug}/assets/${src}.png`).then((r) =>
      setImages(r.images),
    );
  }, [srcs]);

  const change = (next: RoomDef, item: Item | null = selected) => {
    if (def) history.push(def);
    setDef(next);
    setSelected(item);
  };

  useEffect(() => {
    if (!host.current) return;
    const c = new RoomCanvas(host.current, art, images, {
      pick: (item) => setSelected(item),
      drag: (item, x, y, first) => {
        const now = latest.current;
        if (!now) return;
        if (first) history.push(now);
        setDef(moveTo(now, item, x, y, gridRef.current));
      },
    });
    let live = true;
    void c.start().then(() => {
      if (!live) return c.destroy();
      canvas.current = c;
      if (latest.current) setLayoutProblems(c.show(latest.current, null));
    });
    return () => {
      live = false;
      if (canvas.current === c) c.destroy();
      canvas.current = null;
    };
  }, []);
  const gridRef = useRef(grid);
  gridRef.current = grid;

  useEffect(() => {
    canvas.current?.setImages(images);
    if (def && canvas.current) setLayoutProblems(canvas.current.show(def, selected));
  }, [def, selected, images]);

  const undo = () => {
    const before = def && history.undo(def);
    if (before) setDef(before);
  };
  const redo = () => {
    const after = def && history.redo(def);
    if (after) setDef(after);
  };
  const removeSelected = () => {
    if (def && selected) change(remove(def, selected), null);
  };
  useKey('z', undo);
  useKey('y', redo);
  useKey('delete', removeSelected, selected !== null);
  useKey('backspace', removeSelected, selected !== null);
  useKey('escape', () => setSelected(null), selected !== null);

  const save = useMutation({
    mutationFn: (room: RoomDef) => api.saveRoom(slug, id, room),
    onSuccess: (info, room) => {
      const next = { ...room, version: info.version };
      setDef(next);
      setSaved(next);
      void client.invalidateQueries({ queryKey: keys.rooms(slug) });
      toast(props.inUse ? 'Saved: the office screens show it now' : 'Saved');
    },
    onError: (e) => toast(explain(e), 6000),
  });
  const use = useMutation({
    mutationFn: async () => {
      const office = await api.office(slug);
      return api.updateOffice(slug, { settings: { ...office.settings, room: `@${id}` } });
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.office(slug) });
      toast('The office uses this room now');
    },
    onError: (e) => toast(explain(e), 6000),
  });
  const drop = useMutation({
    mutationFn: () => api.deleteRoom(slug, id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.rooms(slug) });
      location.reload();
    },
    onError: (e) => toast(explain(e), 6000),
  });
  const upload = useMutation({
    mutationFn: (file: File) => api.upload(slug, file),
    onSuccess: (asset) => {
      void client.invalidateQueries({ queryKey: keys.assets(slug) });
      if (def) {
        const made = add(def, { type: 'prop', kind: 'image', src: asset.hash, w: asset.width, h: asset.height });
        change(made.def, made.item);
      }
    },
    onError: (e) => toast(explain(e), 6000),
  });

  if (loaded.isError) return <Failure error={loaded.error} />;
  const problems = def ? [...problemsOf(def), ...layoutProblems] : [];
  const dirty = def !== saved && JSON.stringify(def) !== JSON.stringify(saved);

  return (
    <div class="editor">
      <div class="editor-stage">
        <div class="row editor-tools">
          <Button title="Undo (Z)" onClick={undo}>
            Undo
          </Button>
          <Button title="Redo (Y)" onClick={redo}>
            Redo
          </Button>
          <label class="row">
            Snap
            <select value={grid} onChange={(e) => setGrid(Number(e.currentTarget.value))}>
              <option value={1}>1 px</option>
              <option value={4}>4 px</option>
              <option value={8}>8 px</option>
            </select>
          </label>
          <span class="muted">Drag to move · wheel to zoom · right-drag to pan · Delete removes</span>
          <span style={{ marginLeft: 'auto' }} />
          <Button
            kind="primary"
            disabled={!def || !dirty || problems.length > 0 || save.isPending}
            onClick={() => def && save.mutate(def)}
          >
            {dirty ? 'Save' : 'Saved'}
          </Button>
        </div>
        <div class="editor-canvas" ref={host} />
        <Problems items={problems} />
      </div>
      {def ? (
        <aside class="editor-side stack">
          <AddPanel
            art={art}
            onAdd={(what) => {
              const made = add(def, what);
              change(made.def, made.item);
            }}
            onUpload={(file) => upload.mutate(file)}
            uploading={upload.isPending}
            pictures={assets.data?.length ?? 0}
          />
          {selected ? (
            <Inspector
              def={def}
              item={selected}
              art={art}
              onChange={(next) => change(next)}
              onRemove={removeSelected}
            />
          ) : null}
          <RoomPanel def={def} onChange={(next) => change(next)} />
          <Card title="This room">
            <div class="row">
              <Button disabled={props.inUse || use.isPending || dirty} onClick={() => use.mutate()}>
                {props.inUse ? 'The office uses it' : 'Use it in the office'}
              </Button>
              <Button kind="danger" disabled={props.inUse} onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            </div>
          </Card>
        </aside>
      ) : (
        <Loading />
      )}
      <Confirm
        open={confirmDelete}
        title={`Delete the room "${def?.name ?? id}"?`}
        confirm="Delete"
        onConfirm={() => drop.mutate()}
        onClose={() => setConfirmDelete(false)}
      >
        <p>Moments saved in it can no longer be shown.</p>
      </Confirm>
    </div>
  );
}

type AddWhat = Parameters<typeof add>[1];

function AddPanel(props: {
  art: Art;
  onAdd: (what: AddWhat) => void;
  onUpload: (file: File) => void;
  uploading: boolean;
  pictures: number;
}) {
  const kinds = [...props.art.catalogue.keys()].sort();
  const [kind, setKind] = useState(kinds[0] ?? '');
  const [role, setRole] = useState<SpotRole>('coffee');
  return (
    <Card title="Add">
      <div class="row">
        <select value={kind} onChange={(e) => setKind(e.currentTarget.value)} aria-label="Furniture">
          {kinds.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <Button onClick={() => kind && props.onAdd({ type: 'prop', kind })}>Furniture</Button>
      </div>
      <div class="row">
        <Button onClick={() => props.onAdd({ type: 'desk' })}>Desk</Button>
        <select value={role} onChange={(e) => setRole(e.currentTarget.value as SpotRole)} aria-label="Place">
          {FREE_ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <Button onClick={() => props.onAdd({ type: 'spot', role: role as Exclude<SpotRole, 'seat'> })}>Place</Button>
      </div>
      <Field label="Picture" hint={`A PNG up to 960×540. ${props.pictures} uploaded so far.`}>
        <input
          type="file"
          accept="image/png"
          disabled={props.uploading}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) props.onUpload(file);
            e.currentTarget.value = '';
          }}
        />
      </Field>
    </Card>
  );
}

const num = (value: string) => (value.trim() === '' ? undefined : Number(value));

function Inspector(props: {
  def: RoomDef;
  item: Item;
  art: Art;
  onChange: (def: RoomDef) => void;
  onRemove: () => void;
}) {
  const { def, item } = props;
  const list = item.type === 'prop' ? def.props : item.type === 'desk' ? def.desks : def.spots;
  const thing = list[item.index];
  if (!thing) return null;
  const at = (x: number, y: number) => props.onChange(moveTo(def, item, x, y));
  const prop = item.type === 'prop' ? (thing as PropDef) : null;
  const resizable = prop ? (props.art.catalogue.get(prop.kind)?.resizable ?? null) : null;
  const title =
    item.type === 'prop'
      ? (prop?.kind ?? '')
      : item.type === 'desk'
        ? 'Desk'
        : `Place: ${(thing as { role: string }).role}`;
  return (
    <Card
      title={title}
      actions={
        <Button kind="danger" onClick={props.onRemove}>
          Remove
        </Button>
      }
    >
      <div class="row">
        <Field label="x">
          <input type="number" value={thing.x} onChange={(e) => at(Number(e.currentTarget.value), thing.y)} />
        </Field>
        <Field label="y">
          <input type="number" value={thing.y} onChange={(e) => at(thing.x, Number(e.currentTarget.value))} />
        </Field>
      </div>
      {prop && (resizable || prop.kind === 'image') ? (
        <div class="row">
          <Field label="Width">
            <input
              type="number"
              value={prop.w ?? ''}
              onChange={(e) => props.onChange(updateProp(def, item.index, { w: num(e.currentTarget.value) }))}
            />
          </Field>
          <Field label="Height">
            <input
              type="number"
              value={prop.h ?? ''}
              onChange={(e) => props.onChange(updateProp(def, item.index, { h: num(e.currentTarget.value) }))}
            />
          </Field>
        </div>
      ) : null}
      {prop && prop.kind !== 'image' ? (
        <Field label="Colour" hint="Only furniture with a colour of its own takes it.">
          <input
            type="color"
            value={prop.color ?? props.art.catalogue.get(prop.kind)?.color ?? '#888888'}
            onChange={(e) => props.onChange(updateProp(def, item.index, { color: e.currentTarget.value }))}
          />
        </Field>
      ) : null}
      {item.type === 'desk' ? (
        <label class="row">
          <input
            type="checkbox"
            checked={(thing as { spare?: boolean }).spare === true}
            onChange={(e) =>
              props.onChange({
                ...def,
                desks: def.desks.map((d, i) =>
                  i === item.index ? (e.currentTarget.checked ? { ...d, spare: true } : { x: d.x, y: d.y }) : d,
                ),
              })
            }
          />
          Spare: only there while someone needs it
        </label>
      ) : null}
    </Card>
  );
}

function RoomPanel({ def, onChange }: { def: RoomDef; onChange: (def: RoomDef) => void }) {
  const set = (change: Partial<RoomDef>) => onChange({ ...def, ...change });
  const wall = def.surfaces.wall;
  const floor = def.surfaces.floor;
  const surfaces = (part: 'wall' | 'floor', change: Record<string, string>) =>
    set({ surfaces: { ...def.surfaces, [part]: { ...def.surfaces[part], ...change } } });
  return (
    <Card title="Room">
      <Field label="Name">
        <input type="text" maxLength={40} value={def.name} onChange={(e) => set({ name: e.currentTarget.value })} />
      </Field>
      <div class="row">
        <Field label="Width">
          <input
            type="number"
            min={160}
            max={960}
            value={def.size.w}
            onChange={(e) => set({ size: { ...def.size, w: Number(e.currentTarget.value) } })}
          />
        </Field>
        <Field label="Height">
          <input
            type="number"
            min={120}
            max={540}
            value={def.size.h}
            onChange={(e) => set({ size: { ...def.size, h: Number(e.currentTarget.value) } })}
          />
        </Field>
        <Field label="Wall">
          <input
            type="number"
            min={40}
            max={270}
            value={def.wallH}
            onChange={(e) => set({ wallH: Number(e.currentTarget.value) })}
          />
        </Field>
      </div>
      <div class="row">
        <select
          value={wall.style}
          aria-label="Wall style"
          onChange={(e) => surfaces('wall', { style: e.currentTarget.value })}
        >
          <option value="plain">Plain wall</option>
          <option value="brick">Brick wall</option>
        </select>
        <input
          type="color"
          aria-label="Wall"
          value={wall.color}
          onChange={(e) => surfaces('wall', { color: e.currentTarget.value })}
        />
        <input
          type="color"
          aria-label="Wall detail"
          value={wall.alt}
          onChange={(e) => surfaces('wall', { alt: e.currentTarget.value })}
        />
      </div>
      <div class="row">
        <select
          value={floor.style}
          aria-label="Floor style"
          onChange={(e) => surfaces('floor', { style: e.currentTarget.value })}
        >
          <option value="tiles">Tiles</option>
          <option value="planks">Planks</option>
          <option value="plain">Plain floor</option>
        </select>
        <input
          type="color"
          aria-label="Floor"
          value={floor.color}
          onChange={(e) => surfaces('floor', { color: e.currentTarget.value })}
        />
        <input
          type="color"
          aria-label="Floor detail"
          value={floor.alt}
          onChange={(e) => surfaces('floor', { alt: e.currentTarget.value })}
        />
      </div>
    </Card>
  );
}
