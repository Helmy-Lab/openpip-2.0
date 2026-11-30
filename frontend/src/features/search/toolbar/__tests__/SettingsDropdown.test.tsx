import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { renderWithProviders } from '../../../../test/renderWithProviders'
import { SettingsDropdown } from '../SettingsDropdown'
import { useAuthStore } from '../../../../store/authStore'
import { useSearchStore } from '../../searchStore'
import { useCanvasBackgroundStore, useCanvasStyleStore } from '../../network/canvasBackground'

describe('SettingsDropdown', () => {
  it('holds the layout and the canvas colours behind one gear', () => {
    useAuthStore.setState({ isLoggedIn: false, isAdmin: false, token: null })
    renderWithProviders(<SettingsDropdown />)
    fireEvent.click(screen.getByRole('button', { name: 'Network settings' }))

    fireEvent.click(screen.getByRole('radio', { name: /grid/i }))
    expect(useSearchStore.getState().selectedLayout).toBe('grid')

    fireEvent.change(screen.getByLabelText('Background'), { target: { value: '#123456' } })
    expect(useCanvasBackgroundStore.getState().override).toBe('#123456')
    expect(localStorage.getItem('openpip_canvas_background')).toBe('#123456')

    fireEvent.change(screen.getByLabelText('Interactor'), { target: { value: '#00ff00' } })
    expect(useCanvasStyleStore.getState().style).toEqual({ interactorNode: '#00ff00' })

    // Reset clears every choice, the background included.
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }))
    expect(useCanvasStyleStore.getState().style).toEqual({})
    expect(useCanvasBackgroundStore.getState().override).toBeNull()
  })

  describe('in 3D', () => {
    beforeEach(() => {
      useSearchStore.getState().reset()
      useAuthStore.setState({ isLoggedIn: false, isAdmin: false, token: null })
    })

    const open = () => {
      renderWithProviders(<SettingsDropdown />)
      fireEvent.click(screen.getByRole('button', { name: 'Network settings' }))
    }

    it('shows Layout in 2D and none of the 3D sections', () => {
      open()
      expect(screen.getByText('Layout')).toBeInTheDocument()
      expect(screen.queryByText('Camera')).toBeNull()
    })

    it('swaps Layout for Height, Camera and Show, keeping the colours', () => {
      useSearchStore.getState().setCanvasView('3d')
      open()
      expect(screen.queryByText('Layout')).toBeNull()
      expect(screen.getByRole('radiogroup', { name: 'Height' })).toBeInTheDocument()
      expect(screen.getByText('Camera')).toBeInTheDocument()
      expect(screen.getByRole('checkbox', { name: 'Confidence rings' })).toBeChecked()
      expect(screen.getByText('Nodes')).toBeInTheDocument()
    })

    it('offers tissue heights only once a tissue is picked in the sidebar', () => {
      useSearchStore.getState().setCanvasView('3d')
      open()
      expect(screen.getByRole('radio', { name: 'Tissue specificity' })).toBeDisabled()
      expect(screen.getByText(/Pick a tissue under Tissue expression/)).toBeInTheDocument()
    })

    it('turns height on from a picked tissue, and the camera presets set the store', () => {
      useSearchStore.getState().setCanvasView('3d')
      useSearchStore.getState().setTissueFilter('liver', true)
      open()
      fireEvent.click(screen.getByRole('radio', { name: 'Tissue expression' }))
      expect(useSearchStore.getState().heightMode).toBe('expression')
      fireEvent.click(screen.getByRole('button', { name: 'Top' }))
      expect(useSearchStore.getState().cameraPreset).toBe('top')
    })

    it('uses up the Escape that closes it, so the open globe behind stays open', () => {
      open()
      const behind = vi.fn((e: KeyboardEvent) => e.defaultPrevented)
      document.addEventListener('keydown', behind)
      fireEvent.keyDown(document, { key: 'Escape' })
      document.removeEventListener('keydown', behind)
      expect(screen.queryByText('Nodes')).toBeNull()
      expect(behind).toHaveReturnedWith(true)
    })

        it('switches the selected protein\'s globe between tinted glass and solid', () => {
      useSearchStore.getState().setCanvasView('3d')
      open()
      expect(screen.getByRole('radio', { name: 'Glass globe, tinted' })).toBeChecked()
      fireEvent.click(screen.getByRole('radio', { name: 'Solid globe' }))
      expect(useSearchStore.getState().globeStyle).toBe('solid')
    })
  })
})
