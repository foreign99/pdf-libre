import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';

/**
 * Generates a realistic 2-page interactive AcroForm PDF locally in memory so users
 * can test filling, Unicode names, checkboxes, signing, and page ops in one click.
 */
export async function createSampleFormPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();

  // Page 1: Interactive Student Lab & Equipment Waiver
  const p1 = doc.addPage([612, 792]);
  const ink = rgb(0.11, 0.11, 0.13);
  const muted = rgb(0.42, 0.42, 0.46);
  const rule = rgb(0.86, 0.86, 0.88);

  p1.drawRectangle({ x: 0, y: 730, width: 612, height: 62, color: rgb(0.96, 0.96, 0.95) });
  p1.drawText('OPEN CAMPUS MAKERSPACE', { x: 48, y: 762, size: 9, font: bold, color: muted });
  p1.drawText('Lab Access & Equipment Release Form', { x: 48, y: 742, size: 17, font: bold, color: ink });

  p1.drawText('1. Student Information', { x: 48, y: 696, size: 11, font: bold, color: ink });
  p1.drawLine({ start: { x: 48, y: 690 }, end: { x: 564, y: 690 }, thickness: 1, color: rule });

  p1.drawText('Full Legal Name (Unicode supported)', { x: 48, y: 668, size: 9, font: sans, color: muted });
  const nameField = form.createTextField('student_name');
  nameField.addToPage(p1, { x: 48, y: 638, width: 320, height: 24 });

  p1.drawText('Student ID', { x: 388, y: 668, size: 9, font: sans, color: muted });
  const idField = form.createTextField('student_id');
  idField.addToPage(p1, { x: 388, y: 638, width: 176, height: 24 });

  p1.drawText('University Email', { x: 48, y: 614, size: 9, font: sans, color: muted });
  const emailField = form.createTextField('student_email');
  emailField.addToPage(p1, { x: 48, y: 584, width: 320, height: 24 });

  p1.drawText('Department', { x: 388, y: 614, size: 9, font: sans, color: muted });
  const deptField = form.createDropdown('department');
  deptField.addOptions(['Computer Science', 'Mechanical Engineering', 'Design & Media', 'Physics', 'Other']);
  deptField.select('Computer Science');
  deptField.addToPage(p1, { x: 388, y: 584, width: 176, height: 24 });

  p1.drawText('2. Safety Certifications Completed', { x: 48, y: 544, size: 11, font: bold, color: ink });
  p1.drawLine({ start: { x: 48, y: 538 }, end: { x: 564, y: 538 }, thickness: 1, color: rule });

  const checks: Array<[string, string, number]> = [
    ['cert_3d', '3D Printing & Resin Handling Orientation', 512],
    ['cert_laser', 'Laser Cutter Exhaust & Fire Safety', 484],
    ['cert_elec', 'Soldering & Benchtop Power Supply Safety', 456],
  ];
  for (const [fieldName, label, y] of checks) {
    const cb = form.createCheckBox(fieldName);
    cb.addToPage(p1, { x: 48, y: y - 2, width: 16, height: 16 });
    p1.drawText(label, { x: 74, y: y + 2, size: 10, font: sans, color: ink });
  }

  p1.drawText('3. Access Level Requested', { x: 48, y: 416, size: 11, font: bold, color: ink });
  p1.drawLine({ start: { x: 48, y: 410 }, end: { x: 564, y: 410 }, thickness: 1, color: rule });

  const radio = form.createRadioGroup('access_tier');
  radio.addOptionToPage('daytime', p1, { x: 48, y: 382, width: 14, height: 14 });
  p1.drawText('Daytime Supervised (8am–6pm)', { x: 70, y: 385, size: 10, font: sans, color: ink });
  radio.addOptionToPage('afterhours', p1, { x: 280, y: 382, width: 14, height: 14 });
  p1.drawText('24/7 Keycard Access', { x: 302, y: 385, size: 10, font: sans, color: ink });

  p1.drawText('4. Notes / Project Summary', { x: 48, y: 344, size: 11, font: bold, color: ink });
  const notesField = form.createTextField('project_notes');
  notesField.enableMultiline();
  notesField.addToPage(p1, { x: 48, y: 266, width: 516, height: 68 });

  p1.drawText('5. Participant Signature (use the Sign tool to place your signature below)', {
    x: 48,
    y: 224,
    size: 11,
    font: bold,
    color: ink,
  });
  p1.drawRectangle({
    x: 48,
    y: 126,
    width: 330,
    height: 82,
    borderColor: rule,
    borderWidth: 1,
    color: rgb(0.99, 0.99, 0.985),
  });
  p1.drawText('Signature', { x: 56, y: 134, size: 8, font: sans, color: muted });

  p1.drawText('Date', { x: 400, y: 196, size: 9, font: sans, color: muted });
  const dateField = form.createTextField('sign_date');
  dateField.addToPage(p1, { x: 400, y: 166, width: 164, height: 24 });

  p1.drawText('Generated 100% locally in your browser · Page 1 of 2', {
    x: 48,
    y: 44,
    size: 8,
    font: sans,
    color: muted,
  });

  // Page 2: Non-interactive "flat" checklist (great for testing click-to-type and checkmarks)
  const p2 = doc.addPage([612, 792]);
  p2.drawText('Page 2 — Flat / Non-Interactive Checklist (Click anywhere to type or place checkmarks)', {
    x: 48,
    y: 740,
    size: 12,
    font: bold,
    color: ink,
  });
  p2.drawLine({ start: { x: 48, y: 730 }, end: { x: 564, y: 730 }, thickness: 1, color: rule });

  const flatRows = [
    'I have read and understood the emergency shut-off locations.',
    'I agree to return all shared tools and clean my workbench.',
    'I will not share my lab keycard with unauthorized individuals.',
  ];
  flatRows.forEach((line, idx) => {
    const y = 684 - idx * 44;
    p2.drawRectangle({ x: 48, y: y - 4, width: 16, height: 16, borderColor: muted, borderWidth: 1 });
    p2.drawText(line, { x: 76, y: y, size: 10, font: sans, color: ink });
  });

  p2.drawText('Emergency Contact Name: _______________________________________', {
    x: 48,
    y: 520,
    size: 10,
    font: sans,
    color: ink,
  });
  p2.drawText('Emergency Contact Phone: ______________________________________', {
    x: 48,
    y: 482,
    size: 10,
    font: sans,
    color: ink,
  });
  p2.drawText('Generated 100% locally in your browser · Page 2 of 2', {
    x: 48,
    y: 44,
    size: 8,
    font: sans,
    color: muted,
  });

  return doc.save();
}
