/**
 * Pins Ask (Phase 23 §2): a question streams an answer that joins the
 * history, the NEXT question carries the prior exchange, a failed answer
 * offers retry and never becomes context, and a new conversation forgets.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { registerAiProvider } from '@/lib/ai/provider';
import { createStubProvider } from '@/lib/ai/stubProvider';
import { renderWithQueryClient } from '@/test/render';
import { AskChat } from '../AskChat';

const pages = [{ index: 0, text: 'The lease ends in March.' }];

const ask = (q: string) => {
  fireEvent.changeText(screen.getByLabelText('Question about this document'), q);
  fireEvent.press(screen.getByLabelText('Send question'));
};

afterEach(() => registerAiProvider(null));

describe('AskChat', () => {
  it('threads history into follow-up questions', async () => {
    let n = 0;
    const stub = createStubProvider({ chunks: () => [`Answer ${++n} [p.1]`] });
    registerAiProvider(stub);
    const onCite = jest.fn();
    renderWithQueryClient(<AskChat pages={pages} pageCount={1} onCite={onCite} />);

    ask('When does it end?');
    await waitFor(() => expect(screen.getByText('New conversation')).toBeOnTheScreen());
    ask('Can I extend it?');
    await waitFor(() => expect(stub.calls).toHaveLength(2));

    expect(stub.calls[0]).toEqual({ op: 'ask', pages, question: 'When does it end?' });
    expect(stub.calls[1].history).toEqual([
      { role: 'user', text: 'When does it end?' },
      { role: 'assistant', text: 'Answer 1 [p.1]' },
    ]);
    fireEvent.press(screen.getAllByLabelText('Go to page 1')[0]);
    expect(onCite).toHaveBeenCalledWith(0);
  });

  it('keeps a failed question out of the history and offers retry', async () => {
    const stub = createStubProvider({ failWith: 'AI_UNAVAILABLE' });
    registerAiProvider(stub);
    renderWithQueryClient(<AskChat pages={pages} pageCount={1} />);
    ask('Anything?');
    await waitFor(() => expect(screen.getByText('Try again')).toBeOnTheScreen());
    expect(screen.getByText('The AI service is unavailable right now — everything else keeps working.')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(stub.calls).toHaveLength(2));
    expect(stub.calls[1].history).toBeUndefined();
  });

  it('starts over on New conversation', async () => {
    const stub = createStubProvider({ chunks: () => ['ok'] });
    registerAiProvider(stub);
    renderWithQueryClient(<AskChat pages={pages} pageCount={1} />);
    ask('First?');
    await waitFor(() => expect(screen.getByText('New conversation')).toBeOnTheScreen());
    fireEvent.press(screen.getByText('New conversation'));
    ask('Fresh?');
    await waitFor(() => expect(stub.calls).toHaveLength(2));
    expect(stub.calls[1].history).toBeUndefined();
  });
});
