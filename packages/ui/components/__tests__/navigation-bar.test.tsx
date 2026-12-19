import { fireEvent, render, screen } from '@testing-library/react';
import { NavigationBar } from '../navigation-bar';

describe('NavigationBar', () => {
  it('renders title as a non-h1 element so child pages own the page h1', () => {
    render(<NavigationBar title="Athletic Academics Hub" />);

    expect(screen.getByText('Athletic Academics Hub')).toBeInTheDocument();
    expect(screen.getByText('Athletic Academics Hub').tagName).toBe('SPAN');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('omits notifications and user menu buttons when click handlers are not provided', () => {
    render(
      <NavigationBar
        title="Admin"
        notificationCount={3}
        user={{ name: 'Jane Doe', email: 'jane@example.com' }}
      />
    );

    expect(screen.queryByRole('button', { name: /notifications/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /user menu/i })).toBeNull();
  });

  it('renders notifications and user menu buttons when handlers are provided', () => {
    const onNotificationClick = jest.fn();
    const onUserClick = jest.fn();

    render(
      <NavigationBar
        title="Admin"
        notificationCount={2}
        user={{ name: 'Jane Doe', email: 'jane@example.com' }}
        onNotificationClick={onNotificationClick}
        onUserClick={onUserClick}
      />
    );

    const notifButton = screen.getByRole('button', { name: /notifications \(2 unread\)/i });
    const userButton = screen.getByRole('button', { name: /user menu/i });

    fireEvent.click(notifButton);
    fireEvent.click(userButton);

    expect(onNotificationClick).toHaveBeenCalledTimes(1);
    expect(onUserClick).toHaveBeenCalledTimes(1);
  });
});
