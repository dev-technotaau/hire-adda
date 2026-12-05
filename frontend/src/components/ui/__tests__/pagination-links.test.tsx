/**
 * Page links (components/ui/Pagination.tsx `hrefFor`, 5 Dec 2026): each page
 * is a link search engines follow, while a plain click still changes the
 * page in place.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import Pagination from '../Pagination';

const hrefFor = (page: number) => (page > 1 ? `/jobs?page=${page}` : '/jobs');

describe('Pagination with page addresses', () => {
  it('links every other page, previous and next, and leaves the current one a button', () => {
    render(
      <Pagination currentPage={2} totalPages={5} onPageChange={jest.fn()} hrefFor={hrefFor} />,
    );
    expect(screen.getByRole('link', { name: '1' })).toHaveAttribute('href', '/jobs');
    expect(screen.getByRole('link', { name: '3' })).toHaveAttribute('href', '/jobs?page=3');
    expect(screen.getByRole('link', { name: 'Previous page' })).toHaveAttribute('href', '/jobs');
    expect(screen.getByRole('link', { name: 'Next page' })).toHaveAttribute('href', '/jobs?page=3');
    expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-current', 'page');
  });

  it('changes the page in place on a plain click', () => {
    const onPageChange = jest.fn();
    render(
      <Pagination currentPage={1} totalPages={3} onPageChange={onPageChange} hrefFor={hrefFor} />,
    );
    const link = screen.getByRole('link', { name: '2' });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    fireEvent(link, click);
    expect(onPageChange).toHaveBeenCalledWith(2);
    expect(click.defaultPrevented).toBe(true);
  });

  it('lets a click that opens a tab open the page', () => {
    const onPageChange = jest.fn();
    render(
      <Pagination currentPage={1} totalPages={3} onPageChange={onPageChange} hrefFor={hrefFor} />,
    );
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    fireEvent(screen.getByRole('link', { name: '3' }), click);
    expect(onPageChange).not.toHaveBeenCalled();
    expect(click.defaultPrevented).toBe(false);
  });

  it('stays buttons without page addresses, as on the dashboards', () => {
    render(<Pagination currentPage={1} totalPages={3} onPageChange={jest.fn()} />);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByRole('button', { name: '2' })).toBeInTheDocument();
  });
});
