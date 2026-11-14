import { InternalLuauWasmModule } from '../../../src/index.js'
import {
    test,
    rawTest,
    expect,
    expectRejects,
    expectThrows,
    makeContext,
} from '../../util.ts'

test('pcall catches runtime errors', async ({ run }) => {
    await run(`
        local ok, err = pcall(function()
            error("boom")
        end)
        expect(false, ok)
        expect(true, err:find("boom", 1, true) ~= nil)

        local ok, err = pcall(function()
            local missing
            missing()
        end)
        expect(false, ok)
        expect(true, err:find("attempt to call a nil value", 1, true) ~= nil)

        local ok, a, b = pcall(function()
            return 1, 2
        end)
        expect(true, ok)
        expect(1, a)
        expect(2, b)
    `)
})

test('xpcall catches runtime errors', async ({ run }) => {
    await run(`
        local ok, err = xpcall(function()
            error("boom")
        end, function(msg)
            return "handled: " .. msg
        end)
        expect(false, ok)
        expect(true, err:find("handled: ", 1, true) == 1)
        expect(true, err:find("boom", 1, true) ~= nil)

        local ok, err = xpcall(function()
            local missing
            missing()
        end, function(msg)
            return "handled: " .. msg
        end)
        expect(false, ok)
        expect(true, err:find("attempt to call a nil value", 1, true) ~= nil)
    `)
})

test('pcall catches JS errors', async ({ state, run }) => {
    state.env.set(
        'throws',
        () => {
            throw new Error('js boom')
        },
        true,
    )

    await run(`
        local ok, err = pcall(throws)
        expect(false, ok)
        expect(true, tostring(err):find("js boom", 1, true) ~= nil)
    `)
})

test('pcall cannot catch fatal JS errors', true, async ({ state }) => {
    const { FatalJSError } = InternalLuauWasmModule

    state.env.set(
        'fatal',
        () => {
            throw new FatalJSError('fatal')
        },
        true,
    )
    state.env.set(
        'fatalAsync',
        async () => {
            throw new FatalJSError('fatal async')
        },
        true,
    )

    for (const call of [
        'pcall(fatal)',
        'xpcall(fatal, function() end)',
        'pcall(fatalAsync)',
        'xpcall(fatalAsync, function() end)',
    ]) {
        await expectThrows(() => state.loadstring(call, 'test', true)(), call)
    }
})

test('nested pcall keeps unwinding', async ({ run }) => {
    await run(`
        local ok, err = pcall(function()
            local inner, msg = pcall(error, "inner")
            expect(false, inner)
            error("outer: " .. msg)
        end)
        expect(false, ok)
        expect(true, err:find("outer: inner", 1, true) ~= nil)
    `)
})

test('state survives unprotected errors', async ({ state, run }) => {
    await expectRejects(() =>
        state.loadstring('error("unprotected")', 'unprotected', true)(),
    )

    const [ok, value] = await run('return pcall(function() return 7 end)')
    expect(true, ok)
    expect(7, value)
})

rawTest('states torn down in a loop stay isolated', async () => {
    for (let i = 0; i < 100; i++) {
        const { state, run } = await makeContext()
        try {
            state.env.set('double', (n: number) => n * 2, true)

            const [ok, doubled, size] = await run(`
                local ok = pcall(error, "boom")
                local list = {1, 2, 3}
                return ok, double(${i}), #list
            `)

            expect(false, ok)
            expect(i * 2, doubled)
            expect(3, size)
        } finally {
            state.destroy()
        }
    }
})
