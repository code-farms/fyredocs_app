/**
 * Pins PageHeader's structure: the title is a real heading (header role, so
 * screen readers can jump to it), the subtitle renders only when given, and
 * the right slot mounts whatever the screen passes (typically an IconButton).
 */
import { render, screen, userEvent } from '@testing-library/react-native';
import { Plus } from 'lucide-react-native';
import { IconButton } from '../IconButton';
import { PageHeader } from '../PageHeader';

describe('PageHeader', () => {
  it('renders the title with the header role', () => {
    render(<PageHeader title="Library" />);
    expect(screen.getByRole('header', { name: 'Library' })).toBeOnTheScreen();
  });

  it('renders the subtitle only when provided', () => {
    render(<PageHeader title="Library" subtitle="12 documents" />);
    expect(screen.getByText('12 documents')).toBeOnTheScreen();

    render(<PageHeader title="Bare" />);
    expect(screen.getByRole('header', { name: 'Bare' })).toBeOnTheScreen();
    expect(screen.queryByText('12 documents')).toBeNull();
  });

  it('mounts the right-side action and it stays pressable', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    render(
      <PageHeader
        title="Library"
        right={<IconButton icon={Plus} label="Add document" onPress={onPress} />}
      />,
    );
    await user.press(screen.getByRole('button', { name: 'Add document' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
