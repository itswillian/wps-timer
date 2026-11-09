import React, { CSSProperties } from 'react'
import { INK, Task } from '../../lib/pomodoro'
import type { WpsTimer } from '../../lib/useWpsTimer'
import StepButton from '../StepButton/StepButton'

const HEADING: CSSProperties = { margin: 0, font: "700 22px 'Bricolage Grotesque',sans-serif" }
const STEP_VALUE: CSSProperties = {
    minWidth: 28,
    textAlign: 'center',
    font: "700 18px 'Bricolage Grotesque',sans-serif"
}
const STEP_LABEL: CSSProperties = { fontSize: 15, fontWeight: 500, marginRight: 6 }

// The element that actually scrolls the task list: the .tasks-scroll box on desktop, or the page on narrow screens.
function getScroller(el: HTMLElement): HTMLElement {
    let n = el.parentElement
    while (n && n !== document.documentElement) {
        const o = getComputedStyle(n).overflowY
        if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight) return n
        n = n.parentElement
    }
    return (document.scrollingElement ?? document.documentElement) as HTMLElement
}

const TasksCard: React.FC<{ app: WpsTimer }> = ({ app }) => {
    const { state: s, th, now } = app
    const [dragId, setDragId] = React.useState<number | null>(null)
    // Polite live region for reorder announcements; it bypasses the toast queue so they are spoken right away.
    const [live, setLive] = React.useState('')
    // Ends an unfinished drag if the card unmounts in the middle of it.
    const stopDrag = React.useRef<(() => void) | null>(null)
    React.useEffect(() => () => stopDrag.current?.(), [])
    const open = s.tasks.filter((t) => !t.complete)
    const left = open.reduce((a, t) => a + Math.max(t.est - t.done, 0), 0)
    const st = s.settings
    let mins = 0
    if (left > 0) {
        // Simulates the real sequence: the current/remaining focus, then short breaks and a long one every `cycle` focuses.
        let fc = s.mode === 'long' ? 0 : s.focusCount
        mins = s.mode === 'focus' ? s.remaining / 60 : s.remaining / 60 + st.focus
        for (let k = 1; k < left; k++) {
            fc += 1
            mins += (fc % st.cycle === 0 ? st.long : st.short) + st.focus
        }
    }
    // Before the first client render there is no clock yet, so the end time is left out (keeps hydration identical).
    const endTxt =
        now == null
            ? ''
            : ' · fim às ' +
              new Date(now + mins * 60000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    const estimateText =
        left > 0
            ? left + (left === 1 ? ' pomodoro restante' : ' pomodoros restantes') + endTxt
            : 'Nenhum pomodoro pendente.'

    // Drag by pointer (mouse or touch). The row lifts and follows the pointer, the others slide to make room,
    // and the task moves only when released. Cancelling the pointer just restores the list.
    const startDrag = (e: React.PointerEvent<HTMLButtonElement>, id: number) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        if (stopDrag.current) return // a drag is already running (e.g. a second touch point)
        e.preventDefault()
        const handle = e.currentTarget
        const li = handle.closest('li') as HTMLElement | null
        const list = li?.parentElement
        if (!li || !list) return
        const box = getScroller(list)
        const isWindow = box === document.scrollingElement
        try {
            handle.setPointerCapture(e.pointerId)
        } catch {
            // No active pointer (e.g. synthetic event): dragging still works through the element listeners.
        }
        const rows = Array.from(list.children) as HTMLElement[]
        const from = rows.indexOf(li)
        const rects = rows.map((r) => r.getBoundingClientRect())
        const savedTransitions = rows.map((r) => r.style.transition)
        const gap = parseFloat(getComputedStyle(list).rowGap) || 0
        const step = rects[from].height + gap
        const startY = e.clientY
        const startScroll = box.scrollTop
        const startPageY = window.scrollY
        let clientY = e.clientY
        let dy = 0
        let to = from
        let raf = 0
        setDragId(id)

        const paint = () => {
            rows.forEach((r, i) => {
                if (i === from) {
                    r.style.transition = 'none'
                    r.style.transform = 'translateY(' + dy + 'px)'
                    r.style.zIndex = '2'
                    return
                }
                let shift = 0
                if (from < to && i > from && i <= to) shift = -step
                if (from > to && i < from && i >= to) shift = step
                r.style.transition = 'transform .18s ease'
                r.style.transform = shift ? 'translateY(' + shift + 'px)' : ''
            })
        }

        const compute = () => {
            // Includes how far the list has scrolled, so the row and the target follow the pointer's content position.
            // The row must stay under the pointer, so the list's scroll and the page's scroll both count.
            const boxScroll = isWindow ? 0 : box.scrollTop - startScroll
            const pageScroll = window.scrollY - startPageY
            dy = clientY - startY + boxScroll + pageScroll
            const center = rects[from].top + rects[from].height / 2 + dy
            // Number of other rows whose middle is above the dragged centre = the new index.
            let next = 0
            rows.forEach((r, i) => {
                if (i === from) return
                if (rects[i].top + rects[i].height / 2 < center) next++
            })
            to = next
            paint()
        }

        // Scrolls the list while the pointer is near its top or bottom edge.
        const autoScroll = () => {
            const b = isWindow ? { top: 0, bottom: window.innerHeight } : box.getBoundingClientRect()
            let speed = 0
            if (clientY < b.top + 40) speed = -Math.ceil((b.top + 40 - clientY) / 4)
            else if (clientY > b.bottom - 40) speed = Math.ceil((clientY - (b.bottom - 40)) / 4)
            if (speed) {
                box.scrollTop += speed
                compute()
            }
            raf = requestAnimationFrame(autoScroll)
        }

        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return
            clientY = ev.clientY
            compute()
        }

        let done = false
        const finish = (commit: boolean) => {
            if (done) return
            done = true
            if (commit) compute() // refresh the target with the latest scroll before the styles are cleared
            cancelAnimationFrame(raf)
            scrollTarget.removeEventListener('scroll', onScroll)
            if (!isWindow) window.removeEventListener('scroll', onScroll)
            window.removeEventListener('resize', onResize)
            window.removeEventListener('pointermove', onMove)
            window.removeEventListener('pointerup', onUp)
            window.removeEventListener('pointercancel', onCancel)
            handle.removeEventListener('lostpointercapture', onCancel)
            stopDrag.current = null
            rows.forEach((r, i) => {
                r.style.transition = savedTransitions[i]
                r.style.transform = ''
                r.style.zIndex = ''
            })
            setDragId(null)
            if (!commit) return
            if (to !== from) {
                app.moveTaskTo(id, to)
                setLive('Tarefa ' + title + ', posição ' + (to + 1) + ' de ' + rows.length)
            }
            // Keeps keyboard continuity on the moved task without showing the focus ring after a pointer drop.
            handle.dataset.pointerFocus = ''
            setTimeout(() => handle.focus({ preventScroll: true }), 0)
        }
        const onUp = (ev: PointerEvent) => {
            if (ev.pointerId === e.pointerId) finish(true)
        }
        const onCancel = (ev: PointerEvent) => {
            if (ev.pointerId === e.pointerId) finish(false)
        }
        // Scrolling with the pointer still (wheel, keyboard, scrollbar) must also move the row and the target.
        const onScroll = () => compute()
        // A layout change during the drag (window resized, mobile toolbar) would leave the cached positions wrong, so the drag ends.
        const onResize = () => finish(false)
        const title = app.state.tasks.find((x) => x.id === id)?.title ?? ''
        stopDrag.current = () => finish(false)

        const scrollTarget: EventTarget = isWindow ? window : box
        scrollTarget.addEventListener('scroll', onScroll, { passive: true })
        if (!isWindow) window.addEventListener('scroll', onScroll, { passive: true })
        window.addEventListener('resize', onResize)
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onCancel)
        handle.addEventListener('lostpointercapture', onCancel)
        raf = requestAnimationFrame(autoScroll)
    }

    const renderEditing = (t: Task) => (
        <li key={t.id} style={{ listStyle: 'none' }}>
            <form
                onSubmit={(e) => {
                    e.preventDefault()
                    app.saveEdit(t.id)
                }}
                onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                        e.stopPropagation()
                        app.cancelEdit(t.id)
                    }
                }}
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    padding: 14,
                    borderRadius: 16,
                    border: '1.5px solid ' + th.bg,
                    background: '#fff'
                }}
            >
                <input
                    type="text"
                    autoFocus
                    autoComplete="off"
                    aria-label="Editar nome da tarefa"
                    value={s.editText}
                    onChange={(e) => app.setEditText(e.target.value)}
                    style={{
                        height: 48,
                        boxSizing: 'border-box',
                        padding: '0 16px',
                        borderRadius: 12,
                        border: '1px solid #8A93A6',
                        fontSize: 16,
                        color: INK,
                        background: '#F1F3F8',
                        width: '100%',
                        minWidth: 0
                    }}
                />
                {s.editError && (
                    <span role="alert" style={{ fontSize: 14, fontWeight: 500, color: '#B3261E' }}>
                        O nome não pode ficar vazio.
                    </span>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
                    <span style={STEP_LABEL}>Pomodoros</span>
                    <StepButton kind="minus" label="Diminuir pomodoros estimados" onClick={() => app.stepEditEst(-1)} />
                    <span style={STEP_VALUE}>{s.editEst}</span>
                    <StepButton kind="plus" label="Aumentar pomodoros estimados" onClick={() => app.stepEditEst(1)} />
                </div>
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap'
                    }}
                >
                    <button
                        type="button"
                        onClick={() => app.removeTask(t)}
                        aria-label={'Excluir tarefa: ' + t.title}
                        style={{
                            minHeight: 44,
                            padding: 0,
                            fontSize: 15,
                            fontWeight: 600,
                            color: '#B3261E',
                            textDecoration: 'underline'
                        }}
                    >
                        Excluir
                    </button>
                    <div style={{ display: 'flex', gap: 8 }}>
                        <button
                            type="button"
                            onClick={() => app.cancelEdit(t.id)}
                            style={{
                                minHeight: 48,
                                padding: '0 20px',
                                borderRadius: 999,
                                border: '1px solid #8A93A6',
                                fontWeight: 600,
                                fontSize: 15
                            }}
                        >
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            style={{
                                minHeight: 48,
                                padding: '0 24px',
                                borderRadius: 999,
                                background: th.bg,
                                color: '#fff',
                                fontWeight: 600,
                                fontSize: 15
                            }}
                        >
                            Salvar
                        </button>
                    </div>
                </div>
            </form>
        </li>
    )

    const renderTask = (t: Task) => {
        const sel = t.id === s.selected && !t.complete
        return (
            <li
                key={t.id}
                data-task-id={t.id}
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 2,
                    padding: '0 4px 0 2px',
                    borderRadius: 16,
                    border: '1.5px solid ' + (sel ? th.bg : 'transparent'),
                    background: sel ? 'color-mix(in srgb, ' + th.bg + ' 8%, white)' : '#F5F7FB',
                    transition: 'background .2s ease,border-color .2s ease,box-shadow .2s ease',
                    position: 'relative',
                    boxShadow: dragId === t.id ? '0 8px 22px rgba(28,34,48,.18)' : 'none'
                }}
            >
                <button
                    aria-label={'Concluir tarefa: ' + t.title}
                    aria-pressed={t.complete}
                    onClick={() => app.toggleComplete(t)}
                    style={{ width: 44, height: 44, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                    <span
                        style={{
                            width: 24,
                            height: 24,
                            borderRadius: '50%',
                            boxSizing: 'border-box',
                            border: '2px solid ' + (t.complete ? th.bg : '#7C869A'),
                            background: t.complete ? th.bg : 'transparent',
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                        }}
                    >
                        {t.complete && (
                            <svg
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                                style={{
                                    fill: 'none',
                                    stroke: 'currentColor',
                                    strokeWidth: 3.2,
                                    strokeLinecap: 'round',
                                    strokeLinejoin: 'round'
                                }}
                            >
                                <polyline points="5 12.5 10 17.5 19 7" />
                            </svg>
                        )}
                    </span>
                </button>
                <button
                    aria-pressed={sel}
                    onClick={() => app.selectTask(t)}
                    style={{
                        flex: 1,
                        minWidth: 0,
                        minHeight: 44,
                        padding: '6px 4px',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        gap: 2
                    }}
                >
                    <span
                        style={{
                            fontWeight: 600,
                            fontSize: 16,
                            lineHeight: 1.3,
                            textDecoration: t.complete ? 'line-through' : 'none',
                            color: t.complete ? '#5B6475' : INK,
                            overflowWrap: 'anywhere'
                        }}
                    >
                        {t.title}
                    </span>
                </button>
                <span
                    style={{
                        flex: 'none',
                        padding: '4px 10px',
                        borderRadius: 999,
                        background: '#EEF1F6',
                        font: "700 15px 'Bricolage Grotesque',sans-serif",
                        color: INK
                    }}
                >
                    {t.done + '/' + t.est}
                </span>
                <button
                    data-edit-id={t.id}
                    aria-label={'Editar tarefa: ' + t.title}
                    onClick={() => app.startEdit(t)}
                    style={{
                        width: 44,
                        height: 44,
                        flex: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#5B6475'
                    }}
                >
                    <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        style={{
                            fill: 'none',
                            stroke: 'currentColor',
                            strokeWidth: 2.2,
                            strokeLinecap: 'round',
                            strokeLinejoin: 'round'
                        }}
                    >
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                </button>
                <button
                    data-handle-id={t.id}
                    className="task-handle"
                    aria-label={'Reordenar tarefa: ' + t.title + '. Arraste, ou use as setas para cima e para baixo'}
                    onPointerDown={(e) => startDrag(e, t.id)}
                    onBlur={(e) => delete e.currentTarget.dataset.pointerFocus}
                    onKeyDown={(e) => {
                        delete e.currentTarget.dataset.pointerFocus
                        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
                        e.preventDefault()
                        const from = s.tasks.findIndex((x) => x.id === t.id)
                        const to = from + (e.key === 'ArrowUp' ? -1 : 1)
                        if (to < 0 || to >= s.tasks.length) return
                        app.moveTaskTo(t.id, to)
                        setLive('Tarefa ' + t.title + ', posição ' + (to + 1) + ' de ' + s.tasks.length)
                        app.focusHandle(t.id)
                    }}
                    style={{
                        width: 28,
                        height: 44,
                        flex: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#7C869A',
                        cursor: dragId === t.id ? 'grabbing' : 'grab',
                        touchAction: 'none'
                    }}
                >
                    <svg width="12" height="20" viewBox="0 0 12 20" aria-hidden="true" style={{ fill: 'currentColor' }}>
                        {[3, 10, 17].map((cy) => (
                            <React.Fragment key={cy}>
                                <circle cx="3" cy={cy} r="1.6" />
                                <circle cx="9" cy={cy} r="1.6" />
                            </React.Fragment>
                        ))}
                    </svg>
                </button>
            </li>
        )
    }

    return (
        <section
            className={'panel card-tasks ' + (s.view === 'today' ? 'nv-hide' : '')}
            aria-labelledby="tasks-title"
            style={{
                background: '#FCFAF8',
                color: INK,
                borderRadius: 24,
                padding: 20,
                boxShadow: '0 14px 36px rgba(20,10,8,.20),0 2px 4px rgba(20,10,8,.10)',
                display: 'flex',
                flexDirection: 'column',
                gap: 14
            }}
        >
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
                <h2 id="tasks-title" style={HEADING}>
                    Tarefas
                </h2>
                <span style={{ fontSize: 14, color: '#5B6475' }}>
                    {open.length + (open.length === 1 ? ' aberta' : ' abertas')}
                </span>
            </div>

            <div
                role="status"
                aria-live="polite"
                style={{ width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}
            >
                {live}
            </div>
            <div className="tasks-scroll">
                {s.tasks.length > 0 && (
                    <ul
                        className="tasks-list"
                        style={{
                            listStyle: 'none',
                            margin: 0,
                            padding: 0,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8
                        }}
                    >
                        {s.tasks.map((t) => (s.editId === t.id ? renderEditing(t) : renderTask(t)))}
                    </ul>
                )}
            </div>

            {s.tasks.length === 0 && (
                <div style={{ padding: '20px 8px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <strong style={{ font: "700 18px 'Bricolage Grotesque',sans-serif" }}>Nenhuma tarefa ainda</strong>
                    <span style={{ fontSize: 15, color: '#5B6475' }}>
                        Adicione a primeira tarefa para ver quanto tempo falta para terminar o dia.
                    </span>
                </div>
            )}

            <form
                onSubmit={(e) => {
                    e.preventDefault()
                    app.addTask()
                }}
                style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 10,
                    paddingTop: 16,
                    borderTop: '1px solid #E3E7EF'
                }}
            >
                <label
                    htmlFor="new-task"
                    style={{
                        position: 'absolute',
                        width: 1,
                        height: 1,
                        overflow: 'hidden',
                        clip: 'rect(0 0 0 0)',
                        whiteSpace: 'nowrap'
                    }}
                >
                    Nome da tarefa
                </label>
                <input
                    id="new-task"
                    type="text"
                    autoComplete="off"
                    placeholder="O que você vai fazer agora?"
                    value={s.newText}
                    onChange={(e) => app.setNewText(e.target.value)}
                    style={{
                        height: 48,
                        boxSizing: 'border-box',
                        padding: '0 16px',
                        borderRadius: 12,
                        border: '1px solid #8A93A6',
                        fontSize: 16,
                        color: INK,
                        background: '#F1F3F8',
                        flex: '1 1 100%',
                        minWidth: 0
                    }}
                />
                {s.addError && (
                    <span
                        role="alert"
                        style={{ order: 5, flex: '1 1 100%', fontSize: 14, fontWeight: 500, color: '#B3261E' }}
                    >
                        Digite o nome da tarefa para adicioná-la.
                    </span>
                )}
                <div
                    style={{
                        flex: '1 1 100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap'
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ ...STEP_LABEL, marginRight: 8 }}>Pomodoros</span>
                        <StepButton kind="minus" label="Diminuir pomodoros estimados" onClick={() => app.stepNewEst(-1)} />
                        <span style={STEP_VALUE}>{s.newEst}</span>
                        <StepButton kind="plus" label="Aumentar pomodoros estimados" onClick={() => app.stepNewEst(1)} />
                    </div>
                    <button
                        type="submit"
                        style={{
                            flex: '1 1 170px',
                            height: 48,
                            padding: '0 22px',
                            borderRadius: 999,
                            background: th.bg,
                            color: '#fff',
                            fontWeight: 600,
                            fontSize: 16,
                            transition: 'background .9s ease'
                        }}
                    >
                        Adicionar tarefa
                    </button>
                </div>
            </form>

            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '4px 12px',
                    flexWrap: 'wrap'
                }}
            >
                <p style={{ margin: 0, fontSize: 14, color: '#5B6475', lineHeight: 1.4 }}>{estimateText}</p>
                {s.tasks.some((t) => t.complete) && (
                    <button
                        onClick={app.clearDone}
                        style={{
                            minHeight: 44,
                            padding: '0 4px',
                            fontSize: 14,
                            fontWeight: 600,
                            textDecoration: 'underline',
                            color: INK
                        }}
                    >
                        Limpar concluídas
                    </button>
                )}
            </div>
        </section>
    )
}

export default TasksCard
