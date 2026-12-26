import { render } from 'preact';
import '@bprogress/core/css';
import { App } from './App.js';
import './styles.css';

render(<App />, document.getElementById('app')!);
