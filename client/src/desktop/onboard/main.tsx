import { App } from '../../App.tsx';
import { readIdCardsWith } from '../../idCards.ts';
import { openSystem, systemPage } from '../openSystem.tsx';
import { readIdCards } from './idCards.ts';

readIdCardsWith(readIdCards);

export const page = systemPage('onboard', App);
export const open = (): void => openSystem('onboard', page);
