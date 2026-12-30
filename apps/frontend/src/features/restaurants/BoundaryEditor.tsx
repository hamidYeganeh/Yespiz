import { Choice } from '@/features/shared/Choice'
import {
    TextArea as UiTextArea,
    Input as UiInput,
    Button as UiButton,
} from '@heroui/react'
import { useState } from 'react'

type Point = [number, number]
type Parts = Point[][][]
export type Shape =
    | { type: 'Polygon'; coordinates: Point[][] }
    | { type: 'MultiPolygon'; coordinates: Parts }
function polygons(g?: Shape): Parts {
    if (!g) return []
    return g.type === 'Polygon' ? [g.coordinates] : g.coordinates
}
function parse(raw: string) {
    try {
        const shape = JSON.parse(raw)
        if (!['Polygon', 'MultiPolygon'].includes(shape.type)) return
        const parts = polygons(shape)
        if (
            parts.length &&
            parts.every(
                (poly) =>
                    poly.length &&
                    poly.every(
                        (ring) =>
                            ring.length >= 4 &&
                            ring.every(
                                (p) =>
                                    Array.isArray(p) &&
                                    p.length === 2 &&
                                    Number.isFinite(p[0]) &&
                                    Number.isFinite(p[1]) &&
                                    Math.abs(p[0]) <= 180 &&
                                    Math.abs(p[1]) <= 90,
                            ) &&
                            ring[0].join() === ring[ring.length - 1].join(),
                    ),
            )
        )
            return shape as Shape
    } catch {
        return
    }
}
function frame(g?: Shape) {
    const points = polygons(g).flat(2)
    if (!points.length) return { lng: 16.37, lat: 48.21, width: 0.65 }
    const x = points.map((p) => p[0]),
        y = points.map((p) => p[1])
    const left = Math.min(...x),
        right = Math.max(...x),
        top = Math.max(...y),
        bottom = Math.min(...y)
    return {
        lng: (left + right) / 2,
        lat: (top + bottom) / 2,
        width: Math.max(
            0.0001,
            (right - left) * 1.15,
            ((top - bottom) * 2) /
                Math.max(0.1, Math.cos(((top + bottom) * Math.PI) / 360)),
        ),
    }
}
export default function BoundaryEditor({
    name,
    initial,
    city,
}: {
    name: 'geometry' | 'boundary'
    initial?: Shape
    city?: Shape
}) {
    const [raw, setRaw] = useState(initial ? JSON.stringify(initial) : '')
    const [view, setView] = useState(() => frame(city ?? initial))
    const [line, draw] = useState<Point[]>([])
    const [mode, choose] = useState('test')
    const [point, test] = useState<Point>()
    const [error, fail] = useState('')
    const shape = parse(raw)
    const scale = 600 / Math.max(0.00001, view.width)
    const vertical = scale / Math.max(0.1, Math.cos((view.lat * Math.PI) / 180))
    const project = ([x, y]: Point) => [
        300 + (x - view.lng) * scale,
        180 - (y - view.lat) * vertical,
    ]
    const path = (g?: Shape) =>
        polygons(g)
            .map((poly) =>
                poly
                    .map(
                        (r) =>
                            'M' +
                            r.map((p) => project(p).join(',')).join('L') +
                            'Z',
                    )
                    .join(' '),
            )
            .join(' ')
    function finish() {
        const ring = [...line, line[0]]
        const parts = mode === 'replace' ? [] : polygons(shape).slice()
        if (mode === 'hole' && parts.length)
            parts[parts.length - 1] = [...parts[parts.length - 1], ring]
        else parts.push([ring])
        setRaw(
            JSON.stringify(
                parts.length === 1
                    ? { type: 'Polygon', coordinates: parts[0] }
                    : { type: 'MultiPolygon', coordinates: parts },
            ),
        )
        draw([])
        choose('test')
        test(undefined)
    }
    const [inside, mark] = useState(false)
    return (
        <fieldset>
            <legend>
                {name === 'geometry' ? 'Delivery zone' : 'City boundary'}
            </legend>
            <label>
                GeoJSON · longitude, latitude
                <UiTextArea
                    data-yp-control=""
                    ref={(el) => {
                        el?.setCustomValidity(
                            line.length
                                ? 'Finish drawing before saving'
                                : raw && !shape
                                  ? 'Check the geometry'
                                  : '',
                        )
                    }}
                    required
                    rows={4}
                    name={name}
                    value={raw}
                    onChange={(e) => {
                        setRaw(e.target.value)
                        draw([])
                        test(undefined)
                    }}
                />
            </label>
            <label>
                Import geometry or Feature
                <UiInput
                    data-yp-control=""
                    type="file"
                    accept=".json,.geojson"
                    onChange={async (e) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        try {
                            const data = JSON.parse(await file.text())
                            const value = JSON.stringify(
                                data.type === 'Feature' ? data.geometry : data,
                            )
                            const parsed = parse(value)
                            if (!parsed) throw Error()
                            setRaw(value)
                            setView(frame(parsed))
                            draw([])
                            test(undefined)
                            fail('')
                        } catch {
                            fail(
                                'Choose a Polygon or MultiPolygon GeoJSON file.',
                            )
                        }
                    }}
                />
            </label>
            {(error || (raw && !shape)) && (
                <p role="alert">
                    {error || 'Check coordinates and closed rings.'}
                </p>
            )}
            <div className="yp-bar">
                <UiButton
                    data-yp-control=""
                    className="minor"
                    type="button"
                    isDisabled={!shape}
                    onPress={() => setView(frame(shape))}
                >
                    Fit draft
                </UiButton>
                {city && (
                    <UiButton
                        data-yp-control=""
                        className="minor"
                        type="button"
                        onPress={() => setView(frame(city))}
                    >
                        Fit city
                    </UiButton>
                )}
            </div>
            <div
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3,minmax(0,1fr))',
                    gap: 6,
                }}
            >
                {(['lng', 'lat', 'width'] as const).map((k) => (
                    <label key={k}>
                        {k === 'width' ? 'Span °' : k}
                        <UiInput
                            data-yp-control=""
                            key={k + String(view[k])}
                            type="number"
                            step="any"
                            min={
                                k === 'width'
                                    ? 0.00001
                                    : k === 'lat'
                                      ? -90
                                      : -180
                            }
                            max={k === 'width' ? 360 : k === 'lat' ? 90 : 180}
                            defaultValue={view[k]}
                            onBlur={(e) => {
                                if (e.target.value && e.target.validity.valid)
                                    setView({
                                        ...view,
                                        [k]: Number(e.target.value),
                                    })
                            }}
                        />
                    </label>
                ))}
            </div>
            <Choice
                value={mode}
                onChange={(selectedValue) => {
                    choose(selectedValue)
                    draw([])
                    test(undefined)
                }}
                label="Click to"
                options={[
                    { id: 'test', label: 'Test a point' },
                    { id: 'replace', label: 'Draw new outline' },
                    { id: 'add', label: 'Add separate part', disabled: !shape },
                    {
                        id: 'hole',
                        label: 'Cut hole in last part',
                        disabled: !shape,
                    },
                ]}
            />
            <svg
                viewBox="0 0 600 360"
                aria-label="Boundary preview"
                style={{
                    width: '100%',
                    background: '#f1f5f4',
                    cursor: 'crosshair',
                    borderRadius: 12,
                }}
                onClick={(e) => {
                    const svg = e.currentTarget,
                        matrix = svg.getScreenCTM()
                    if (!matrix) return
                    const p = new DOMPoint(
                        e.clientX,
                        e.clientY,
                    ).matrixTransform(matrix.inverse())
                    const location: Point = [
                        +(view.lng + (p.x - 300) / scale).toFixed(7),
                        +(view.lat - (p.y - 180) / vertical).toFixed(7),
                    ]
                    if (mode === 'test') {
                        test(location)
                        mark(
                            svg
                                .querySelector<SVGPathElement>('[data-draft]')
                                ?.isPointInFill(p) ?? false,
                        )
                    } else draw([...line, location])
                }}
            >
                {Array.from({ length: 10 }, (_, i) => (
                    <path
                        key={i}
                        d={'M' + 60 * i + ' 0v360M0 ' + 60 * i + 'h600'}
                        stroke="#d7e1df"
                    />
                ))}
                <path
                    d={path(city)}
                    stroke="#51677f"
                    fill="none"
                    strokeWidth="3"
                />
                <path
                    data-draft
                    d={path(shape)}
                    fillRule="evenodd"
                    stroke="#146252"
                    fill="#2a977e40"
                    strokeWidth="2"
                />
                <path
                    d={path(initial)}
                    fill="none"
                    stroke="#c65520"
                    strokeDasharray="6 6"
                    strokeWidth="2"
                />
                <polyline
                    fill="none"
                    stroke="#202832"
                    strokeWidth="3"
                    points={line.map((p) => project(p).join(',')).join(' ')}
                />
                {[...line, ...(point ? [point] : [])].map((p, i) => (
                    <circle
                        key={i}
                        cx={project(p)[0]}
                        cy={project(p)[1]}
                        r="5"
                        fill="#c33d15"
                    />
                ))}
            </svg>
            <small>
                Green · draft {city && ' / Blue · city'}{' '}
                {initial && ' / Orange · saved'}
            </small>
            {point && (
                <p role="status">
                    {point.join(', ')} ·{' '}
                    {inside ? 'Inside draft' : 'Outside draft'}
                </p>
            )}
            {mode !== 'test' && (
                <div className="yp-bar">
                    <UiButton
                        data-yp-control=""
                        type="button"
                        isDisabled={!line.length}
                        className="minor"
                        onPress={() => draw(line.slice(0, -1))}
                    >
                        Undo point
                    </UiButton>
                    <UiButton
                        data-yp-control=""
                        type="button"
                        isDisabled={line.length < 3}
                        onClick={finish}
                    >
                        Finish ring ({line.length})
                    </UiButton>
                </div>
            )}
            {line.length > 0 && <small>Finish drawing before saving.</small>}
        </fieldset>
    )
}
export function CompareAreas({
    current,
    prior,
}: {
    current: Shape
    prior: Shape
}) {
    const all: Shape = {
        type: 'MultiPolygon',
        coordinates: [...polygons(current), ...polygons(prior)],
    }
    const { lng, lat, width } = frame(all)
    const scale = 600 / width
    const vertical = scale / Math.max(0.1, Math.cos((lat * Math.PI) / 180))
    const path = (g: Shape) =>
        polygons(g)
            .flat()
            .map(
                (r) =>
                    'M' +
                    r
                        .map(([x, y]) =>
                            [
                                300 + (x - lng) * scale,
                                180 - (y - lat) * vertical,
                            ].join(','),
                        )
                        .join('L') +
                    'Z',
            )
            .join(' ')
    return (
        <figure style={{ margin: 0 }}>
            <svg
                viewBox="0 0 600 360"
                style={{ width: '100%', background: '#f1f5f4' }}
                aria-label="Compare boundaries"
            >
                <path
                    d={path(current)}
                    stroke="#146252"
                    fill="#2a977e40"
                    fillRule="evenodd"
                    strokeWidth="3"
                />
                <path
                    d={path(prior)}
                    stroke="#c65520"
                    fill="#c6552018"
                    fillRule="evenodd"
                    strokeWidth="3"
                    strokeDasharray="8 6"
                />
            </svg>
            <figcaption>Green · current / Orange · selected version</figcaption>
        </figure>
    )
}
