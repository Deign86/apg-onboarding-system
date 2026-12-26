import { CertifyApp } from '../../certify/CertifyApp.tsx';
import { openSystem, systemPage } from '../openSystem.tsx';

export const page = systemPage('certify', CertifyApp);
export const open = (): void => openSystem('certify', page);
