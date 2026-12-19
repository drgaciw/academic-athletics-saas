import { render, screen } from '@testing-library/react';
import { Sidebar, type SidebarItem } from '../sidebar';

const navItems: SidebarItem[] = [
  { label: 'Overview', href: '/admin' },
  { label: 'Students', href: '/admin/students' },
  { label: 'Programs', href: '/admin/programs' },
];

describe('Sidebar active-item matching', () => {
  it('highlights parent /admin only when on exact /admin route', () => {
    render(<Sidebar items={navItems} currentPath="/admin" />);

    expect(screen.getByRole('link', { name: 'Overview' })).toHaveClass('bg-accent');
    expect(screen.getByRole('link', { name: 'Students' })).not.toHaveClass('bg-accent');
    expect(screen.getByRole('link', { name: 'Programs' })).not.toHaveClass('bg-accent');
  });

  it('does not highlight /admin when a more specific sibling route matches', () => {
    render(<Sidebar items={navItems} currentPath="/admin/students" />);

    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveClass('bg-accent');
    expect(screen.getByRole('link', { name: 'Students' })).toHaveClass('bg-accent');
    expect(screen.getByRole('link', { name: 'Programs' })).not.toHaveClass('bg-accent');
  });

  it('highlights only the most specific prefix sibling on deep nested routes', () => {
    render(<Sidebar items={navItems} currentPath="/admin/students/123/edit" />);

    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveClass('bg-accent');
    expect(screen.getByRole('link', { name: 'Students' })).toHaveClass('bg-accent');
    expect(screen.getByRole('link', { name: 'Programs' })).not.toHaveClass('bg-accent');
  });

  it('falls back to /admin prefix match when no more specific sibling matches', () => {
    render(<Sidebar items={navItems} currentPath="/admin/audit" />);

    expect(screen.getByRole('link', { name: 'Overview' })).toHaveClass('bg-accent');
    expect(screen.getByRole('link', { name: 'Students' })).not.toHaveClass('bg-accent');
  });
});
