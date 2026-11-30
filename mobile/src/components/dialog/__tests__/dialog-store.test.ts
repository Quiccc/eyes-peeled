import { close, dismiss, finishClose, getState, resetDialogs, showAlert, showMenu } from '../dialog-store';

const title = () => getState().current?.title;

beforeEach(resetDialogs);

describe('dialog store', () => {
  it('shows one dialog at a time, in order', () => {
    showAlert('first');
    showMenu({ title: 'second', items: [] });
    expect(title()).toBe('first');

    close();
    expect(getState().closing).toBe(true);
    finishClose();
    expect(title()).toBe('second');
    expect(getState().current?.kind).toBe('menu');

    close();
    finishClose();
    expect(getState().current).toBeNull();
  });

  it("runs a button's action only once the dialog has gone, after the next one is up", () => {
    const seen: (string | undefined)[] = [];
    const go = () => seen.push(title());
    showAlert('a', undefined, [{ text: 'Go', onPress: go }]);
    showAlert('b');

    close(go); // what pressing "Go" does
    expect(seen).toEqual([]);
    finishClose();
    expect(seen).toEqual(['b']);
  });

  it('ignores a second close while closing', () => {
    const first = jest.fn();
    const second = jest.fn();
    showAlert('a');
    close(first);
    close(second);
    finishClose();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it('dismiss runs the cancel button', () => {
    const cancel = jest.fn();
    showAlert('a', undefined, [{ text: 'Cancel', style: 'cancel', onPress: cancel }, { text: 'OK' }]);
    dismiss();
    finishClose();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('dismiss does nothing when the dialog has no cancel button', () => {
    showAlert('a', undefined, [{ text: 'Yes' }, { text: 'No' }]);
    dismiss();
    expect(getState().closing).toBe(false);
  });

  it('dismiss runs onDismiss when cancelable without a cancel button', () => {
    const onDismiss = jest.fn();
    showAlert('a', undefined, [{ text: 'Yes' }], { cancelable: true, onDismiss });
    dismiss();
    finishClose();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('a message with no buttons can be dismissed', () => {
    showAlert('Oops', 'Something went wrong');
    dismiss();
    finishClose();
    expect(getState().current).toBeNull();
  });

  it('an action that opens another dialog shows it next', () => {
    showMenu({ title: 'menu', items: [] });
    close(() => showAlert('confirm'));
    finishClose();
    expect(title()).toBe('confirm');
  });
});
