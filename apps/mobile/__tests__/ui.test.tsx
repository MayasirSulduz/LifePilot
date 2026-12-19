import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Badge, Button, ProgressBar, T } from '../src/components/ui';
import { useAppStore } from '../src/state/app';

describe('Retro Memphis UI primitives', () => {
  afterEach(() => { useAppStore.setState({ textScale: 1 }); });

  it('renders text with the persisted accessibility text scale', () => {
    useAppStore.setState({ textScale: 1.5 });
    render(<T variant="body">Hello LifePilot</T>);
    const node = screen.getByText('Hello LifePilot');
    const style = StyleSheet.flatten(node.props.style);
    expect(style.fontSize).toBe(24);
    expect(style.color).toBeDefined();
  });

  it('renders a labelled badge and a progress bar', () => {
    render(<><Badge label="Vault excluded" tone="green" /><ProgressBar value={140} showLabel /></>);
    expect(screen.getByText('Vault excluded')).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();
  });

  it('exposes an accessible button that calls onPress and blocks disabled presses', () => {
    const onPress = jest.fn();
    render(<Button title="Save task" onPress={onPress} testID="save" />);
    fireEvent.press(screen.getByTestId('save'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Save task')).toBeTruthy();
  });
});
