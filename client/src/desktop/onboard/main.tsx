import { App } from '../../App.tsx';
import { readIdCardsWith } from '../../idCards.ts';
import { openSystem } from '../openSystem.tsx';
import { readIdCards } from './idCards.ts';

readIdCardsWith(readIdCards);
openSystem('onboard', App);
