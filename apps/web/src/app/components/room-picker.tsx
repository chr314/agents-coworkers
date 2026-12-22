import { useQuery } from '@tanstack/preact-query';
import type { Dressed } from '../live/office';
import { useArt } from '../queries';
import type { Choice } from './refs';

export function RoomPicker(props: {
  office: Dressed;
  rooms: (Choice & { version?: number })[];
  value: string;
  onChange: (ref: string) => void;
}) {
  const { office, value } = props;
  const art = useArt().data;
  // A room that has gone since it was picked stays on the list for as long as it is the one picked.
  const rooms = props.rooms.some((r) => r.ref === value) ? props.rooms : [{ ref: value, label: value }, ...props.rooms];
  const pictures = useQuery({
    queryKey: ['room-pictures', office.slug, rooms.map((r) => [r.ref, 'version' in r ? r.version : 0])],
    queryFn: () =>
      import('../live/office').then((m) =>
        m.drawRooms(
          art!,
          office,
          rooms.map((r) => r.ref),
        ),
      ),
    enabled: art !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  }).data;
  return (
    <fieldset class="rooms">
      <legend class="sr-only">Room</legend>
      {rooms.map((r) => (
        <label key={r.ref}>
          <span class="room-picture">{pictures?.[r.ref] ? <img src={pictures[r.ref]} alt="" /> : null}</span>
          <span class="room-name">
            <input type="radio" name="room" checked={r.ref === value} onChange={() => props.onChange(r.ref)} />
            {r.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
