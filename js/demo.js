// Beispieldaten – ausschließlich fiktiv.
import { store } from './store.js';
import { currentSchoolYear } from './util.js';

const NAMES = ['Alex B.', 'Bo K.', 'Charlie N.', 'Dani R.', 'Eli S.', 'Fin T.', 'Gesa W.', 'Hanna Z.'];

export function createDemoCourse() {
  const course = store.put('courses', { name: 'Musik 6x (Beispiel)', subject: 'Musik', level: 'SI', schoolYear: currentSchoolYear() });
  NAMES.forEach((displayName) => store.put('students', { courseId: course.id, displayName, archived: false }));
  return course.id;
}
