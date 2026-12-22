document.getElementById('f').addEventListener('submit', (e) => {
  e.preventDefault();
  document.getElementById('out').textContent = 'Nothing was sent. On a real form, this click is yours: read every answer first.';
});
