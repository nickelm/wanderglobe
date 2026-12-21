/** The model viewer page (viewer.html): the engine's dev viewer, through its exports map (D-684). */
import { startViewer } from '@nickelm/wanderglobe/dev/viewer';

void startViewer({ home: import.meta.env.BASE_URL });
