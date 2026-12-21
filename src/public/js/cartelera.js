document.addEventListener('DOMContentLoaded', () => {
    const filterButtons = Array.from(document.querySelectorAll('.filter-btn'));
    const cards = Array.from(document.querySelectorAll('#events-grid .event-card'));

    if (filterButtons.length === 0 || cards.length === 0) return;

    for (const btn of filterButtons) {
        btn.addEventListener('click', () => {
            const target = btn.dataset.filter || 'all';
            for (const b of filterButtons) {
                b.classList.toggle('is-active', b === btn);
            }
            for (const card of cards) {
                const cat = card.dataset.category || '';
                card.hidden = target !== 'all' && cat !== target;
            }
        });
    }
});
