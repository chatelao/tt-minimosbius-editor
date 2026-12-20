import { render } from 'preact';
import './styles/tokens.css';
import { AppShell } from './components/AppShell';

render(<AppShell />, document.getElementById('app')!);
