import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '../data-table';

type RowItem = {
  id: string;
  name: string;
  score: number;
};

const columns: ColumnDef<RowItem>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    enableSorting: true,
  },
  {
    accessorKey: 'score',
    header: 'Score',
    enableSorting: false,
  },
];

const sampleData: RowItem[] = [
  { id: '1', name: 'Charlie', score: 90 },
  { id: '2', name: 'Alice', score: 95 },
  { id: '3', name: 'Bob', score: 85 },
];

describe('DataTable', () => {
  it('shows item range instead of row selection count when selectable defaults to false', () => {
    render(<DataTable columns={columns} data={sampleData} pageSize={2} />);

    expect(screen.getByText('Showing 1–2 of 3')).toBeInTheDocument();
    expect(screen.queryByText(/row\(s\) selected/i)).not.toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Showing 3–3 of 3')).toBeInTheDocument();
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
  });

  it('shows row selection count when selectable is true', () => {
    render(<DataTable columns={columns} data={sampleData} selectable />);

    expect(screen.getByText('0 of 3 row(s) selected.')).toBeInTheDocument();
  });

  it('shows 0 results and Page 0 of 0 when data is empty or filtered out', () => {
    render(
      <DataTable
        columns={columns}
        data={sampleData}
        searchable
        searchColumn="name"
        searchPlaceholder="Search names..."
      />
    );

    const searchInput = screen.getByLabelText('Search names...');
    fireEvent.change(searchInput, { target: { value: 'NoSuchPerson' } });

    expect(screen.getByText('0 results')).toBeInTheDocument();
    expect(screen.getByText('Page 0 of 0')).toBeInTheDocument();
    expect(screen.queryByText('Page 1 of 0')).not.toBeInTheDocument();
  });

  it('renders keyboard-accessible button sort headers with aria-sort on TableHead', () => {
    render(<DataTable columns={columns} data={sampleData} />);

    const headers = screen.getAllByRole('columnheader');
    const nameHeader = headers[0];
    const scoreHeader = headers[1];

    expect(nameHeader).toHaveAttribute('aria-sort', 'none');
    expect(scoreHeader).not.toHaveAttribute('aria-sort');

    const sortButton = within(nameHeader).getByRole('button', { name: /Name/i });
    expect(sortButton).toHaveAttribute('type', 'button');
    expect(within(scoreHeader).queryByRole('button')).toBeNull();

    fireEvent.click(sortButton);
    expect(nameHeader).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(sortButton);
    expect(nameHeader).toHaveAttribute('aria-sort', 'descending');
  });

  it('exposes searchPlaceholder as aria-label on the search input', () => {
    render(
      <DataTable
        columns={columns}
        data={sampleData}
        searchable
        searchColumn="name"
        searchPlaceholder="Filter students"
      />
    );

    expect(screen.getByRole('textbox', { name: 'Filter students' })).toBeInTheDocument();
  });
});
