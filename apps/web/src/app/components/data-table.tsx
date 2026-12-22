import {
  type ColumnDef,
  createColumnHelper,
  createSortedRowModel,
  type RowData,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
} from '@tanstack/preact-table';

export const tableKit = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
});
export type TableKit = typeof tableKit;

export const columnsOf = <T extends RowData>() => createColumnHelper<TableKit, T>();

const ARROW = { asc: ' ▲', desc: ' ▼' } as const;

export function DataTable<T extends RowData>({
  columns,
  data,
  empty,
}: {
  // biome-ignore lint/suspicious/noExplicitAny: columns of a row have values of every type
  columns: ColumnDef<TableKit, T, any>[];
  data: T[];
  empty: string;
}) {
  const table = useTable({ features: tableKit, columns, data });
  if (data.length === 0) return <p class="muted">{empty}</p>;
  return (
    <div class="table-wrap">
      <table class="grid">
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => {
                const sorted = header.column.getIsSorted();
                return (
                  <th
                    key={header.id}
                    aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                  >
                    {header.column.getCanSort() ? (
                      <button type="button" onClick={header.column.getToggleSortingHandler()}>
                        <table.FlexRender header={header} />
                        {sorted ? ARROW[sorted] : null}
                      </button>
                    ) : (
                      <table.FlexRender header={header} />
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id}>
              {row.getAllCells().map((cell) => (
                <td key={cell.id}>
                  <table.FlexRender cell={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
