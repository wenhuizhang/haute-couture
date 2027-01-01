// Turning pictures.
// Figures (.person) are real turntables: each is a sprite of 8 views, 45° apart,
// so turning shows the front, both sides and the back of the garment.
// Posters and fabric swatches are flat sheets and simply turn in 3D space.
// A live 3D scene marked data-turn (the figures of the colour page) is told
// the angle with a "turn" event and turns its own models.
//
// Hover with a mouse: the pointer grows into a ring and the picture turns.
// Click: the picture holds its angle. Click again: it carries on turning.
// Touch: the first tap starts the turn, later taps hold and resume it.
(() => {
    const SELECTOR = '.person, main img, .texture-sample, [data-turn]'
    const VIEWS = 8, STEP = 360 / VIEWS
    const FIGURE_SPEED = 100, SHEET_SPEED = 80   // degrees per second
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const states = new WeakMap(), active = new Set()
    let current = null, pointerType = 'mouse', px = 0, py = 0, running = false, last = 0, ring = null

    const stateOf = el => {
        let state = states.get(el)
        if (!state) states.set(el, state = { el, angle: 0, frozen: false, touch: false, figure: el.classList.contains('person'), scene: el.hasAttribute('data-turn'), view: 0, ghost: null })
        return state
    }
    const spinning = state => !state.frozen && (state === current || state.touch)
    const viewPosition = view => (view / (VIEWS - 1) * 100) + '% center'

    // Layout box in page coordinates. Unlike getBoundingClientRect this ignores the
    // 3D transform, so the hit area stays put while a sheet turns edge-on.
    function inside(el, x, y) {
        let left = 0, top = 0
        for (let node = el; node; node = node.offsetParent) {
            left += node.offsetLeft; top += node.offsetTop
            if (node !== el) { left += node.clientLeft; top += node.clientTop }
        }
        x += scrollX; y += scrollY
        return x >= left && x <= left + el.offsetWidth && y >= top && y <= top + el.offsetHeight
    }

    // Shows one view of a figure; the previous view fades out over it.
    function showView(state, view) {
        if (view === state.view) return
        const { el } = state
        if (!state.ghost) {
            state.ghost = el.appendChild(document.createElement('i'))
            state.ghost.setAttribute('aria-hidden', 'true')
        }
        state.ghost.style.backgroundPosition = viewPosition(state.view)
        state.ghost.getAnimations().forEach(animation => animation.cancel())
        state.ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'linear' })
        state.view = view
        el.style.backgroundPosition = view ? viewPosition(view) : ''
    }

    function paint(state) {
        const { el } = state, rest = !state.frozen && !spinning(state) && state.angle === 0
        if (state.figure) showView(state, ((Math.round(state.angle / STEP) % VIEWS) + VIEWS) % VIEWS)
        else if (state.scene) el.dispatchEvent(new CustomEvent('turn', { detail: { angle: state.angle } }))
        else el.style.transform = rest ? '' : 'perspective(900px) rotateY(' + state.angle.toFixed(2) + 'deg)'
        if (rest) {
            delete el.dataset.spin; delete el.dataset.view
            active.delete(state)
        } else {
            el.dataset.spin = state.frozen ? 'frozen' : spinning(state) ? 'spinning' : 'returning'
            if (state.figure) el.dataset.view = state.view
        }
    }

    function frame(now) {
        const dt = Math.min(.05, (now - last) / 1000); last = now
        let busy = false
        for (const state of active) {
            if (!state.el.isConnected) { active.delete(state); if (current === state) leave(); continue }
            if (spinning(state)) {
                state.angle += (state.figure ? FIGURE_SPEED : SHEET_SPEED) * dt; busy = true
            } else if (!state.frozen) {
                // Back to the front, the short way round.
                const gap = Math.round(state.angle / 360) * 360 - state.angle
                if (state.figure) {
                    const move = FIGURE_SPEED * 4 * dt
                    if (Math.abs(gap) <= move) state.angle = 0
                    else { state.angle += Math.sign(gap) * move; busy = true }
                } else if (Math.abs(gap) < .3) state.angle = 0
                else { state.angle += gap * (1 - Math.exp(-dt * 7)); busy = true }
            }
            paint(state)
        }
        running = busy
        if (busy) requestAnimationFrame(frame)
    }

    function wake(state) {
        active.add(state); paint(state); showRing()
        if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame) }
    }

    function showRing() {
        if (!ring) {
            ring = document.createElement('div')
            ring.className = 'spin-cursor'
            ring.setAttribute('aria-hidden', 'true')
            document.body.append(ring)
        }
        const on = !!current
        document.documentElement.classList.toggle('spin-hover', on)
        ring.classList.toggle('on', on)
        if (!on) return
        ring.style.left = px + 'px'; ring.style.top = py + 'px'
        ring.dataset.state = current.frozen ? 'frozen' : 'spinning'
    }

    function leave() {
        const state = current
        current = null
        if (state) wake(state)
        showRing()
    }

    function track(target) {
        if (current && !(current.el.isConnected && inside(current.el, px, py))) leave()
        if (!current) {
            const el = target?.closest?.(SELECTOR)
            if (el && inside(el, px, py)) { current = stateOf(el); wake(current) }
        }
        showRing()
    }

    document.addEventListener('pointerdown', event => { pointerType = event.pointerType || 'mouse' }, true)
    document.addEventListener('pointermove', event => {
        if (event.pointerType !== 'mouse') return
        pointerType = 'mouse'; px = event.clientX; py = event.clientY
        track(event.target)
    }, { passive: true })
    addEventListener('scroll', () => { if (current) track(document.elementFromPoint(px, py)) }, { passive: true })
    document.documentElement.addEventListener('pointerleave', () => { if (current) leave() })
    addEventListener('blur', () => { if (current) leave() })

    // Capture phase: a picture inside a link holds or resumes instead of navigating.
    document.addEventListener('click', event => {
        if (event.button !== 0 || event.detail === 0) return
        const x = event.clientX, y = event.clientY
        let state = null
        if (pointerType === 'mouse') {
            if (current && inside(current.el, x, y)) state = current
        } else {
            state = [...active].find(s => s.touch && s.el.isConnected && inside(s.el, x, y)) || null
            if (!state) { const el = event.target.closest?.(SELECTOR); if (el) state = stateOf(el) }
        }
        if (!state) return
        event.preventDefault(); event.stopPropagation()
        if (pointerType !== 'mouse' && !state.touch) state.touch = true
        else state.frozen = !state.frozen
        wake(state)
    }, true)
})()
