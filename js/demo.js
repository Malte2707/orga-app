// Beispieldaten – ausschließlich fiktiv.
import { store } from './store.js';
import { uuid, todayISO, currentSchoolYear } from './util.js';

const NAMES = ['Alex B.', 'Bo K.', 'Charlie N.', 'Dani R.', 'Eli S.', 'Fin T.', 'Gesa W.', 'Hanna Z.'];

export function createDemoCourse() {
  const cats = [{ id: uuid(), name: 'Mündlich / Mitarbeit', weight: 60 }, { id: uuid(), name: 'Schriftlich', weight: 40 }];
  const course = store.put('courses', {
    name: 'Musik 6x (Beispiel)', subject: 'Musik', level: 'SI', gradeScale: 'notes',
    schoolYear: currentSchoolYear(), cumulative: false, categories: cats, currentTerm: 1,
  });
  const vals = ['1-', '2+', '2', '2-', '3+', '3', '2', '1'];
  NAMES.forEach((displayName, i) => {
    const s = store.put('students', { courseId: course.id, displayName, archived: false });
    store.put('grades', { studentId: s.id, courseId: course.id, categoryId: cats[0].id, value: vals[i], date: todayISO(), term: 1, comment: 'Beispiel' });
    if (i % 2 === 0) store.put('grades', { studentId: s.id, courseId: course.id, categoryId: cats[1].id, value: vals[(i + 3) % vals.length], date: todayISO(), term: 1, comment: 'Test (Beispiel)' });
  });
  return course.id;
}
