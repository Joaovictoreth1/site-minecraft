const ACHIEVEMENTS_LIST = [
    { id: 'Taking Inventory', title: 'Abrindo o inventário', desc: 'Abra o inventário ou o menu de fabricação com [E].', score: 10, unlocked: false },
    { id: 'Chest Hunter', title: 'Caça ao baú', desc: 'Abra ou recolha o baú inicial no forte.', score: 10, unlocked: false },
    { id: 'Getting Wood', title: 'Coletando madeira', desc: 'Extraia um bloco do tronco de uma árvore.', score: 15, unlocked: false },
    { id: 'Benchmarking', title: 'Bancada pronta', desc: 'Fabrique uma bancada de trabalho.', score: 15, unlocked: false },
    { id: 'Time to Strike', title: 'Hora de atacar!', desc: 'Fabrique uma picareta, um machado ou uma espada.', score: 15, unlocked: false },
    { id: 'Getting an Upgrade', title: 'Ferramentas melhores', desc: 'Fabrique uma picareta ou uma espada de pedra.', score: 15, unlocked: false },
    { id: 'Monster Hunter', title: 'Caçador de monstros', desc: 'Derrote um zumbi ou um creeper.', score: 10, unlocked: false },
    { id: 'Adventurer', title: 'Aventureiro', desc: 'Descubra pelo menos três biomas diferentes.', score: 10, unlocked: false },
    { id: 'Acquire Hardware', title: 'Metal na fornalha', desc: 'Funda um lingote de ferro na fornalha.', score: 15, unlocked: false },
    { id: 'Sweet Dreams', title: 'Bons sonhos', desc: 'Durma em uma cama.', score: 10, unlocked: false }
];

export class XboxAchv {
    static unlock(id) {1
        let ach = ACHIEVEMENTS_LIST.find(a => a.id === id);
        if (!ach || ach.unlocked) return;
        ach.unlocked = true;

        let el = document.getElementById('achiev-popup');
        let title = document.getElementById('achiev-name');
        if(el && title) {
                title.innerText = `${ach.score}G - ${ach.title}`;
                el.removeAttribute('aria-hidden');
                el.classList.add('show');
            if(window.App && window.App.audio) window.App.audio.playAchievement();
                clearTimeout(this.popupTimer);
                this.popupTimer = setTimeout(() => {
                    el.classList.remove('show');
                    el.setAttribute('aria-hidden', 'true');
                }, 4400);
        }
        XboxAchv.saveProfile();
        XboxAchv.updateUI();
    }

    static loadProfile() {
        try {
            const unlocked = new Set(JSON.parse(localStorage.getItem('behemoth.achievements') || '[]'));
            ACHIEVEMENTS_LIST.forEach(achievement => {
                achievement.unlocked = unlocked.has(achievement.id);
            });
        } catch {}
    }

    static saveProfile() {
        try {
            localStorage.setItem('behemoth.achievements', JSON.stringify(
                ACHIEVEMENTS_LIST.filter(achievement => achievement.unlocked).map(achievement => achievement.id)
            ));
        } catch {}
    }

    static getTotalScore() {
        return ACHIEVEMENTS_LIST.reduce((acc, a) => acc + (a.unlocked ? a.score : 0), 0);
    }

    static getMaxScore() {
        return ACHIEVEMENTS_LIST.reduce((acc, a) => acc + a.score, 0);
    }

    static updateUI() {
        let total = XboxAchv.getTotalScore();
        const max = XboxAchv.getMaxScore();
        let m1 = document.getElementById('menu-gamerscore');
        let m2 = document.getElementById('modal-gamerscore');
        if(m1) m1.innerText = `${total}/${max}G`;
        if(m2) m2.innerText = `${total} / ${max} G`;

        let cont = document.getElementById('achv-list-container');
        if(!cont) return;
        cont.innerHTML = '';
        ACHIEVEMENTS_LIST.forEach(a => {
            let row = document.createElement('div');
            row.className = `achievement-row ${a.unlocked ? 'unlocked' : ''}`;
            row.innerHTML = `
                <div><strong>${a.title}</strong><p>${a.desc}</p></div>
                <div class="achievement-score">${a.unlocked ? 'Obtida' : 'Pendente'}<br>${a.score} G</div>
            `;
            cont.appendChild(row);
        });
    }
}
