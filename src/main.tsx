import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import { installTapHaptics } from './haptics';
import './styles.css';

registerSW({ immediate: true });
installTapHaptics();
render(<App />, document.getElementById('app')!);
