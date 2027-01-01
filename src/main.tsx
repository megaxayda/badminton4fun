import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import { installTapHaptics } from './haptics';
import { applyMotion } from './motion';
import './styles.css';

registerSW({ immediate: true });
installTapHaptics();
applyMotion();
render(<App />, document.getElementById('app')!);
