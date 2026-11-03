/**
 * Pins the specialized-scanner actions (Phase 23 §5): a business card
 * shares a vCard, a receipt's category is editable and exports every
 * receipt, each table exports as CSV, and an empty expense export says so.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { decodeExtraction } from '@/lib/ai/extraction';
import type { LocalDocument } from '@/lib/library/types';
import { renderWithQueryClient } from '@/test/render';
import { ExtractionActions } from '../ExtractionActions';

const mockContact = jest.fn(async () => undefined);
const mockTable = jest.fn(async () => undefined);
const mockExpenses = jest.fn(async () => 3);
jest.mock('@/lib/ai/exportActions', () => ({
  shareContactCard: (...a: unknown[]) => mockContact(...(a as [])),
  shareTableCsv: (...a: unknown[]) => mockTable(...(a as [])),
  shareExpenseCsv: () => mockExpenses(),
}));
const mockSave = jest.fn(async () => undefined);
jest.mock('@/lib/ai/extractRun', () => ({ saveExtraction: (...a: unknown[]) => mockSave(...(a as [])) }));
const mockInfo = jest.fn();
jest.mock('@/lib/toast', () => ({ toast: { info: (m: string) => mockInfo(m), error: jest.fn(), success: jest.fn() } }));
jest.mock('@/components/ui/ActionSheet', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    ActionSheet: ({ visible, actions }: { visible: boolean; actions: { label: string; onPress: () => void }[] }) =>
      visible
        ? actions.map((a) => (
            <Pressable key={a.label} onPress={a.onPress}>
              <Text>{a.label}</Text>
            </Pressable>
          ))
        : null,
  };
});

const doc = { id: 'd1', name: 'Scan' } as LocalDocument;
const ex = (raw: object) => decodeExtraction(raw)!;

describe('ExtractionActions', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shares a business card as a contact', async () => {
    const card = ex({ docType: 'business_card', fields: { name: 'Asha' } });
    renderWithQueryClient(<ExtractionActions doc={doc} extraction={card} />);
    fireEvent.press(screen.getByText('Save contact'));
    await waitFor(() => expect(mockContact).toHaveBeenCalledWith(card, 'Scan'));
  });

  it('edits a receipt category and exports all receipts', async () => {
    const receipt = ex({ docType: 'receipt', fields: { total: 10, category: 'food' } });
    renderWithQueryClient(<ExtractionActions doc={doc} extraction={receipt} />);
    expect(screen.getByText('Food')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Change'));
    fireEvent.press(screen.getByText('Fuel'));
    await waitFor(() =>
      expect(mockSave).toHaveBeenCalledWith('d1', expect.objectContaining({ fields: { total: 10, category: 'fuel' } })),
    );
    fireEvent.press(screen.getByText('Export all receipts (CSV)'));
    await waitFor(() => expect(mockExpenses).toHaveBeenCalled());
    expect(mockInfo).not.toHaveBeenCalled();
  });

  it('says so when there are no receipts to export', async () => {
    mockExpenses.mockResolvedValueOnce(0);
    renderWithQueryClient(<ExtractionActions doc={doc} extraction={ex({ docType: 'receipt', fields: {} })} />);
    fireEvent.press(screen.getByText('Export all receipts (CSV)'));
    await waitFor(() => expect(mockInfo).toHaveBeenCalledWith('No receipts with detected details yet.'));
  });

  it('exports each table', async () => {
    const t = { header: ['Item', 'Qty'], rows: [['Rice', '2']] };
    renderWithQueryClient(<ExtractionActions doc={doc} extraction={ex({ docType: 'invoice', fields: {}, tables: [t] })} />);
    expect(screen.getByText('1 row × 2 columns')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Export CSV'));
    await waitFor(() => expect(mockTable).toHaveBeenCalledWith(t, 'Scan', 0));
  });

  it('offers nothing for a plain letter', () => {
    renderWithQueryClient(<ExtractionActions doc={doc} extraction={ex({ docType: 'letter', fields: {} })} />);
    expect(screen.queryByText('Save contact')).toBeNull();
    expect(screen.queryByText('Export CSV')).toBeNull();
  });
});
