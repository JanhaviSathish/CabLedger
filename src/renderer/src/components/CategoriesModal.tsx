import { useEffect, useState } from 'react'
import { Check, Eye, EyeOff, Plus } from 'lucide-react'
import type { ExpenseCategory } from '@shared/types'
import { api, errMessage, unwrap, useAsync } from '../lib/api'
import { useApp } from '../context/AppContext'
import { FormError, LoadingBlock, Modal } from './ui'

function CategoryRow({ category, onChanged }: { category: ExpenseCategory; onChanged: () => void }) {
  const { toast } = useApp()
  const [name, setName] = useState(category.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = name.trim() !== category.name

  useEffect(() => {
    setName(category.name)
  }, [category.name])

  async function save(next: { name?: string; active?: boolean }) {
    setError(null)
    setBusy(true)
    try {
      const saved = await unwrap(api.expenses.saveCategory({ id: category.id, name: next.name ?? name.trim(), active: next.active ?? category.active }))
      toast.success(
        next.active !== undefined
          ? `${saved.name} ${saved.active ? 'restored' : 'hidden'}`
          : `Category renamed to ${saved.name}`
      )
      onChanged()
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="category-row">
      <input
        type="text"
        value={name}
        disabled={busy}
        aria-label={`Name of ${category.name}`}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && dirty) void save({})
        }}
      />
      {!category.active && <span className="badge badge-gray">Hidden</span>}
      <button type="button" className="btn btn-sm" disabled={busy || !dirty || !name.trim()} onClick={() => void save({})} title="Save new name">
        <Check /> Save
      </button>
      <button
        type="button"
        className="btn btn-sm"
        disabled={busy}
        onClick={() => void save({ active: !category.active })}
        title={category.active ? 'Hide this category from new expenses' : 'Show this category again'}
      >
        {category.active ? <EyeOff /> : <Eye />}
        {category.active ? 'Hide' : 'Restore'}
      </button>
      {error && <div className="hint danger-text" style={{ flexBasis: '100%' }}>{error}</div>}
    </div>
  )
}

export function CategoriesModal({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const { toast } = useApp()
  const state = useAsync<ExpenseCategory[]>(() => unwrap(api.expenses.categories()), [])
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function add() {
    setError(null)
    if (!newName.trim()) return setError('Enter a category name')
    setBusy(true)
    try {
      const saved = await unwrap(api.expenses.saveCategory({ name: newName.trim() }))
      toast.success(`Category ${saved.name} added`)
      setNewName('')
      state.reload()
      onChanged()
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setBusy(false)
    }
  }

  function refresh() {
    state.reload()
    onChanged()
  }

  return (
    <Modal
      title="Expense categories"
      sub="Rename, hide or add categories. Hiding a category only removes it from new entries — past expenses keep it."
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Done
        </button>
      }
    >
      {state.loading && !state.data ? (
        <LoadingBlock />
      ) : (
        <>
          <FormError>{error}</FormError>
          <div className="category-list">
            {(state.data ?? []).map((c) => (
              <CategoryRow key={c.id} category={c} onChanged={refresh} />
            ))}
          </div>
          <div className="category-add">
            <input
              type="text"
              value={newName}
              placeholder="New category name"
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void add()
              }}
            />
            <button type="button" className="btn btn-primary" onClick={() => void add()} disabled={busy || !newName.trim()}>
              <Plus /> Add
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
