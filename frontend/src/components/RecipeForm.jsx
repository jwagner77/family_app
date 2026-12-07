import React, { useState, useEffect, useRef } from 'react';
import { Plus, Trash2, ArrowUp, ArrowDown, Save, X, Image as ImageIcon, GripVertical } from 'lucide-react';

let recipeItemUidSeq = 0;
const createItemUid = (prefix = 'item') => `${prefix}_${Date.now()}_${++recipeItemUidSeq}`;

export default function RecipeForm({ recipe, onSuccess, onCancel, showToast }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [prepTime, setPrepTime] = useState('');
  const [cookTime, setCookTime] = useState('');
  const [servings, setServings] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');

  const [ingredients, setIngredients] = useState([{ _uid: createItemUid('ing'), amount: '', unit: '', name: '', raw_text: '' }]);
  const [instructions, setInstructions] = useState([{ _uid: createItemUid('inst'), step_number: 1, instruction_text: '' }]);
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(false);

  // Drag-and-drop state for Ingredients, Instructions, and Notes
  const [dragState, setDragState] = useState(null); // { section, fromIndex }
  const [dragOverState, setDragOverState] = useState(null); // { section, index }
  const [dragArmedKey, setDragArmedKey] = useState(null);
  const dragStateRef = useRef(null);
  const dragOverRef = useRef(null);

  // Tags state
  const [tags, setTags] = useState('');
  const [retainedTags, setRetainedTags] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    const fetchTags = async () => {
      try {
        const res = await fetch('/api/tags');
        if (res.ok) {
          const data = await res.json();
          setRetainedTags(data);
        }
      } catch (err) {
        console.error('Failed to load reusable tags in form:', err);
      }
    };
    fetchTags();
  }, []);

  const getTagSuggestions = (query) => {
    if (!query) return retainedTags.slice(0, 10);
    const parts = query.split(',');
    const lastPart = parts[parts.length - 1].trim().toLowerCase();
    if (!lastPart) return retainedTags.slice(0, 10);
    return retainedTags.filter(tag => tag.toLowerCase().includes(lastPart) && !parts.slice(0, -1).map(p => p.trim().toLowerCase()).includes(tag.toLowerCase())).slice(0, 8);
  };

  const handleSelectTagSuggestion = (suggestion) => {
    const parts = tags.split(',');
    parts[parts.length - 1] = ' ' + suggestion;
    setTags(parts.join(', ').trim() + ', ');
  };

  const renderTagSuggestions = () => {
    const suggestions = getTagSuggestions(tags);
    if (suggestions.length === 0) return null;
    return (
      <div 
        style={{
          position: 'absolute',
          top: '100%',
          left: 0,
          right: 0,
          zIndex: 1000,
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-sm)',
          boxShadow: 'var(--shadow-md)',
          maxHeight: '150px',
          overflowY: 'auto',
          marginTop: '0.25rem'
        }}
      >
        {suggestions.map((s, idx) => (
          <div
            key={idx}
            onMouseDown={(e) => {
              e.preventDefault();
              handleSelectTagSuggestion(s);
            }}
            style={{
              padding: '0.5rem 0.75rem',
              cursor: 'pointer',
              fontSize: '0.85rem',
              transition: 'background var(--transition-fast)',
              borderBottom: idx < suggestions.length - 1 ? '1px solid var(--border-color)' : 'none',
              color: 'var(--text-main)',
              textAlign: 'left'
            }}
            onMouseEnter={(e) => e.currentTarget.style.background = 'var(--border-color)'}
            onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
          >
            {s}
          </div>
        ))}
      </div>
    );
  };

  // Pre-fill fields if we are editing an existing recipe
  useEffect(() => {
    if (recipe) {
      setTitle(recipe.title || '');
      setDescription(recipe.description || '');
      setPrepTime(recipe.prep_time ? String(recipe.prep_time) : '');
      setCookTime(recipe.cook_time ? String(recipe.cook_time) : '');
      setServings(recipe.servings ? String(recipe.servings) : '');
      setSourceUrl(recipe.source_url || '');
      setImagePreview(recipe.image_path || '');
      setTags(recipe.tags || '');
      
      if (recipe.ingredients && recipe.ingredients.length > 0) {
        setIngredients(recipe.ingredients.map(ing => ({
          _uid: createItemUid('ing'),
          amount: ing.amount || '',
          unit: ing.unit || '',
          name: ing.name || '',
          raw_text: ing.raw_text || ''
        })));
      } else {
        setIngredients([{ _uid: createItemUid('ing'), amount: '', unit: '', name: '', raw_text: '' }]);
      }

      if (recipe.instructions && recipe.instructions.length > 0) {
        setInstructions(recipe.instructions.map((inst, idx) => ({
          _uid: createItemUid('inst'),
          step_number: idx + 1,
          instruction_text: inst.instruction_text || ''
        })));
      } else {
        setInstructions([{ _uid: createItemUid('inst'), step_number: 1, instruction_text: '' }]);
      }

      if (recipe.notes && recipe.notes.length > 0) {
        setNotes(recipe.notes.map(n => ({
          _uid: createItemUid('note'),
          note_text: typeof n === 'string' ? n : (n.note_text || '')
        })));
      } else {
        setNotes([]);
      }
    }
  }, [recipe]);

  // Drag-and-drop reordering helper for all 3 list sections
  const reorderSectionItems = (section, fromIndex, toIndex) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;

    if (section === 'ingredients') {
      setIngredients((prev) => {
        if (fromIndex >= prev.length || toIndex >= prev.length) return prev;
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next;
      });
    } else if (section === 'instructions') {
      setInstructions((prev) => {
        if (fromIndex >= prev.length || toIndex >= prev.length) return prev;
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next.map((item, idx) => ({ ...item, step_number: idx + 1 }));
      });
    } else if (section === 'notes') {
      setNotes((prev) => {
        if (fromIndex >= prev.length || toIndex >= prev.length) return prev;
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next;
      });
    }
  };

  const resetDragState = () => {
    dragStateRef.current = null;
    dragOverRef.current = null;
    setDragState(null);
    setDragOverState(null);
    setDragArmedKey(null);
  };

  const getRowDragProps = (section, index) => {
    const key = `${section}-${index}`;
    const isDragging = dragState?.section === section && dragState?.fromIndex === index;
    const isDropTarget =
      dragState?.section === section &&
      dragOverState?.section === section &&
      dragOverState?.index === index &&
      dragState?.fromIndex !== index;
    const dropPositionClass = isDropTarget
      ? (dragState.fromIndex < index ? 'drop-after' : 'drop-before')
      : '';

    return {
      'data-dnd-section': section,
      'data-dnd-index': index,
      draggable: dragArmedKey === key,
      onDragStart: (e) => {
        if (dragArmedKey !== key) {
          e.preventDefault();
          return;
        }
        const nextDrag = { section, fromIndex: index };
        dragStateRef.current = nextDrag;
        setDragState(nextDrag);
        e.dataTransfer.effectAllowed = 'move';
        try {
          e.dataTransfer.setData('text/plain', `${section}:${index}`);
        } catch (_) {}
      },
      onDragOver: (e) => {
        const active = dragStateRef.current;
        if (!active || active.section !== section) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!dragOverRef.current || dragOverRef.current.section !== section || dragOverRef.current.index !== index) {
          const nextOver = { section, index };
          dragOverRef.current = nextOver;
          setDragOverState(nextOver);
        }
      },
      onDrop: (e) => {
        const active = dragStateRef.current;
        if (!active || active.section !== section) return;
        e.preventDefault();
        reorderSectionItems(section, active.fromIndex, index);
        resetDragState();
      },
      onDragEnd: () => {
        resetDragState();
      },
      classNameExtra: `recipe-dnd-row${isDragging ? ' is-dragging' : ''}${dropPositionClass ? ` ${dropPositionClass}` : ''}`
    };
  };

  const getHandleProps = (section, index) => {
    const key = `${section}-${index}`;
    return {
      onMouseDown: () => setDragArmedKey(key),
      onMouseUp: () => {
        if (!dragStateRef.current) setDragArmedKey(null);
      },
      onTouchStart: () => {
        const nextDrag = { section, fromIndex: index };
        const nextOver = { section, index };
        dragStateRef.current = nextDrag;
        dragOverRef.current = nextOver;
        setDragState(nextDrag);
        setDragOverState(nextOver);
      },
      onTouchMove: (e) => {
        const active = dragStateRef.current;
        if (!active || active.section !== section) return;
        const touch = e.touches && e.touches[0];
        if (!touch) return;
        const el = document.elementFromPoint(touch.clientX, touch.clientY);
        const targetRow = el?.closest?.(`[data-dnd-section="${section}"]`);
        if (targetRow) {
          const targetIdx = parseInt(targetRow.getAttribute('data-dnd-index'), 10);
          if (!Number.isNaN(targetIdx)) {
            if (!dragOverRef.current || dragOverRef.current.index !== targetIdx) {
              const nextOver = { section, index: targetIdx };
              dragOverRef.current = nextOver;
              setDragOverState(nextOver);
            }
          }
        }
      },
      onTouchEnd: () => {
        const active = dragStateRef.current;
        const over = dragOverRef.current;
        if (active && over && active.section === over.section && active.fromIndex !== over.index) {
          reorderSectionItems(active.section, active.fromIndex, over.index);
        }
        resetDragState();
      },
      onTouchCancel: () => resetDragState(),
      title: 'Drag to reorder'
    };
  };

  // Handle image select
  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setImageFile(file);
      setImagePreview(URL.createObjectURL(file));
    }
  };

  // Ingredients handlers
  const handleIngredientChange = (index, field, value) => {
    const newIngredients = [...ingredients];
    newIngredients[index] = { ...newIngredients[index], [field]: value };
    
    // Auto-update raw_text
    if (field !== 'raw_text') {
      const amt = newIngredients[index].amount;
      const unt = newIngredients[index].unit;
      const nm = newIngredients[index].name;
      newIngredients[index].raw_text = `${amt} ${unt} ${nm}`.trim().replace(/\s+/g, ' ');
    }
    
    setIngredients(newIngredients);
  };

  const addIngredient = () => {
    setIngredients([...ingredients, { _uid: createItemUid('ing'), amount: '', unit: '', name: '', raw_text: '' }]);
  };

  const removeIngredient = (index) => {
    if (ingredients.length === 1) {
      setIngredients([{ _uid: createItemUid('ing'), amount: '', unit: '', name: '', raw_text: '' }]);
    } else {
      setIngredients(ingredients.filter((_, idx) => idx !== index));
    }
  };

  // Instructions handlers
  const handleInstructionChange = (index, value) => {
    const newInstructions = [...instructions];
    newInstructions[index] = { ...newInstructions[index], instruction_text: value };
    setInstructions(newInstructions);
  };

  const addInstruction = () => {
    setInstructions([...instructions, { _uid: createItemUid('inst'), step_number: instructions.length + 1, instruction_text: '' }]);
  };

  const removeInstruction = (index) => {
    const filtered = instructions.filter((_, idx) => idx !== index);
    // Re-index steps
    const reindexed = filtered.map((inst, idx) => ({
      ...inst,
      step_number: idx + 1
    }));
    setInstructions(reindexed.length === 0 ? [{ _uid: createItemUid('inst'), step_number: 1, instruction_text: '' }] : reindexed);
  };

  const moveInstruction = (index, direction) => {
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === instructions.length - 1) return;
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    reorderSectionItems('instructions', index, targetIdx);
  };

  // Notes handlers
  const handleNoteChange = (index, value) => {
    const newNotes = [...notes];
    newNotes[index] = { ...newNotes[index], note_text: value };
    setNotes(newNotes);
  };

  const addNote = () => {
    setNotes([...notes, { _uid: createItemUid('note'), note_text: '' }]);
  };

  const removeNote = (index) => {
    setNotes(notes.filter((_, idx) => idx !== index));
  };

  // Form Submit handler
  const handleSubmit = async (e) => {
    e.preventDefault();

    // Keep any ingredient/instruction/note row that has content in any field
    const validIngredients = ingredients
      .filter(ing => (ing.name || '').trim() !== '' || (ing.amount || '').trim() !== '' || (ing.unit || '').trim() !== '')
      .map(ing => ({
        amount: (ing.amount || '').trim(),
        unit: (ing.unit || '').trim(),
        name: (ing.name || '').trim(),
        raw_text: (ing.raw_text || `${ing.amount || ''} ${ing.unit || ''} ${ing.name || ''}`).trim().replace(/\s+/g, ' ')
      }));
    const validInstructions = instructions
      .filter(inst => (inst.instruction_text || '').trim() !== '')
      .map((inst, idx) => ({
        step_number: idx + 1,
        instruction_text: inst.instruction_text
      }));
    const validNotes = notes
      .filter(n => (n.note_text || '').trim() !== '')
      .map((n, idx) => ({
        step_number: idx + 1,
        note_text: n.note_text.trim()
      }));

    setLoading(true);

    const recipeData = {
      title: title.trim(),
      description: description.trim(),
      prep_time: prepTime ? parseInt(prepTime, 10) : null,
      cook_time: cookTime ? parseInt(cookTime, 10) : null,
      servings: servings ? parseInt(servings, 10) : null,
      source_url: sourceUrl.trim(),
      ingredients: validIngredients,
      instructions: validInstructions,
      notes: validNotes,
      image_path: imagePreview && !imagePreview.startsWith('blob:') ? imagePreview : '',
      tags: tags.trim()
    };

    // Prepare multipart form data if image is selected
    const formData = new FormData();
    formData.append('recipe', JSON.stringify(recipeData));
    if (imageFile) {
      formData.append('image', imageFile);
    }

    try {
      const isEdit = recipe && recipe.id;
      const url = isEdit ? `/api/recipes/${recipe.id}` : '/api/recipes';
      const method = isEdit ? 'PUT' : 'POST';
      
      const res = await fetch(url, {
        method,
        body: formData // Body is FormData
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save recipe');
      }

      const savedId = isEdit ? recipe.id : data.id;
      showToast(isEdit ? 'Recipe updated successfully!' : 'Recipe created successfully!', 'success');
      onSuccess(savedId);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form 
      onSubmit={handleSubmit} 
      noValidate
      style={{ 
        display: 'flex', 
        flexDirection: 'column', 
        flex: 1, 
        minHeight: 0, 
        overflow: 'hidden' 
      }}
    >
      {/* Scrollable Form Body */}
      <div 
        style={{ 
          flex: 1, 
          overflowY: 'auto', 
          padding: '1.5rem', 
          display: 'flex', 
          flexDirection: 'column', 
          gap: '1.5rem' 
        }}
      >
        <div className="dual-pane recipe-top-pane" style={{ gap: '2rem', flexShrink: 0 }}>
          {/* Left Side Metadata */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', minWidth: 0, width: '100%' }}>
            <div className="form-group">
              <label htmlFor="title">Recipe Title</label>
              <input 
                id="title"
                type="text" 
                className="input-control" 
                placeholder="e.g. Grandma's Famous Lasagna" 
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="description">Description</label>
              <textarea 
                id="description"
                className="input-control" 
                placeholder="Provide a brief summary of the dish, background story, or notes..." 
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="grid-3-col">
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="prep-time" style={{ minHeight: '2.5rem', display: 'flex', alignItems: 'flex-end' }}>Prep Time (mins)</label>
                <input 
                  id="prep-time"
                  type="number" 
                  className="input-control" 
                  placeholder="e.g. 15"
                  value={prepTime}
                  onChange={(e) => setPrepTime(e.target.value)}
                  min="0"
                />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="cook-time" style={{ minHeight: '2.5rem', display: 'flex', alignItems: 'flex-end' }}>Cook Time (mins)</label>
                <input 
                  id="cook-time"
                  type="number" 
                  className="input-control" 
                  placeholder="e.g. 45"
                  value={cookTime}
                  onChange={(e) => setCookTime(e.target.value)}
                  min="0"
                />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="servings" style={{ minHeight: '2.5rem', display: 'flex', alignItems: 'flex-end' }}>Servings</label>
                <input 
                  id="servings"
                  type="number" 
                  className="input-control" 
                  placeholder="e.g. 6"
                  value={servings}
                  onChange={(e) => setServings(e.target.value)}
                  min="0"
                />
              </div>
            </div>

          <div className="form-group">
            <label htmlFor="source-url">Recipe Source Website URL</label>
            <input 
              id="source-url"
              type="text" 
              className="input-control" 
              placeholder="https://example.com/lasagna"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
            />
          </div>

          <div className="form-group" style={{ position: 'relative' }}>
            <label htmlFor="tags">Tags (comma-separated, e.g. Breakfast, Dinner, Dessert)</label>
            <input 
              id="tags"
              type="text" 
              className="input-control" 
              placeholder="e.g. Breakfast, Dinner, Dessert, Keto, Spicy..."
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
            />
            {showSuggestions && renderTagSuggestions()}
          </div>
        </div>

        {/* Right Side Image Upload */}
        <div className="form-group" style={{ height: '100%', justifyContent: 'flex-start', width: '100%', marginBottom: 0 }}>
          <label>Recipe Image</label>
          <div 
            style={{ 
              width: '100%', 
              height: '240px', 
              border: '1px solid var(--border-color)', 
              borderRadius: 'var(--radius-md)', 
              display: 'flex', 
              flexDirection: 'column', 
              alignItems: 'center', 
              justifyContent: 'center', 
              overflow: 'hidden', 
              position: 'relative', 
              background: 'var(--bg-app)' 
            }}
          >
            {imagePreview ? (
              <>
                <img src={imagePreview} alt="Preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                <button 
                  type="button" 
                  onClick={() => { setImageFile(null); setImagePreview(''); }}
                  style={{ 
                    position: 'absolute', 
                    top: '10px', 
                    right: '10px', 
                    background: 'rgba(0,0,0,0.5)', 
                    color: '#fff', 
                    border: 'none', 
                    borderRadius: '50%', 
                    width: '32px', 
                    height: '32px', 
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.25rem' 
                  }}
                  title="Remove Image"
                >
                  ×
                </button>
              </>
            ) : (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                <ImageIcon size={48} style={{ color: 'var(--border-color)', marginBottom: '0.75rem' }} />
                <p style={{ fontSize: '0.85rem' }}>No image selected</p>
              </div>
            )}
          </div>
          <input 
            type="file" 
            accept="image/*" 
            id="file-upload-input"
            onChange={handleImageChange} 
            style={{ display: 'none' }} 
          />
          <button 
            type="button" 
            className="btn btn-secondary" 
            onClick={() => document.getElementById('file-upload-input').click()}
            style={{ marginTop: '0.75rem', width: '100%' }}
          >
            Upload Photo
          </button>
        </div>
      </div>

      <hr style={{ border: 'none', borderTop: '1px solid var(--border-color)', margin: '0.5rem 0', flexShrink: 0 }} />

      {/* Lists Editor */}
      <div className="dual-pane recipe-lists-pane" style={{ gap: '2rem', flexShrink: 0 }}>
        {/* Ingredients Column */}
        <div style={{ minWidth: 0, width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ fontSize: '1.25rem', margin: 0 }}>Ingredients List</h3>
              <span className="text-muted" style={{ fontSize: '0.75rem' }}>Drag handle to reorder</span>
            </div>
            <button type="button" className="btn btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }} onClick={addIngredient}>
              <Plus size={16} /> Add Ingredient
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', paddingRight: '0.25rem' }}>
            {ingredients.map((ing, idx) => {
              const { classNameExtra, ...dragRowProps } = getRowDragProps('ingredients', idx);
              return (
                <div
                  key={ing._uid || idx}
                  className={`recipe-ingredient-row ${classNameExtra}`}
                  {...dragRowProps}
                >
                  <button
                    type="button"
                    className="recipe-dnd-handle"
                    aria-label={`Drag ingredient ${idx + 1} to reorder`}
                    {...getHandleProps('ingredients', idx)}
                  >
                    <GripVertical size={16} />
                  </button>
                  <span 
                    className="ingredient-step-number"
                    style={{ 
                      background: 'var(--primary-light)', 
                      color: 'var(--primary)', 
                      width: '28px', 
                      height: '28px', 
                      borderRadius: '50%', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      fontWeight: '700',
                      fontSize: '0.8rem',
                      flexShrink: 0 
                    }}
                  >
                    {idx + 1}
                  </span>
                  <input 
                    type="text" 
                    className="input-control ingredient-amount" 
                    placeholder="Amt (1/2)" 
                    value={ing.amount} 
                    onChange={(e) => handleIngredientChange(idx, 'amount', e.target.value)}
                  />
                  <input 
                    type="text" 
                    className="input-control ingredient-unit" 
                    placeholder="Unit (cup)" 
                    value={ing.unit} 
                    onChange={(e) => handleIngredientChange(idx, 'unit', e.target.value)}
                  />
                  <input 
                    type="text" 
                    className="input-control ingredient-name" 
                    placeholder="Ingredient Name" 
                    value={ing.name} 
                    onChange={(e) => handleIngredientChange(idx, 'name', e.target.value)}
                  />
                  <button 
                    type="button" 
                    className="btn btn-outline" 
                    style={{ padding: '0.65rem', color: 'var(--danger)', flexShrink: 0 }} 
                    onClick={() => removeIngredient(idx)}
                    title="Remove ingredient"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Instructions Column */}
        <div style={{ minWidth: 0, width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ fontSize: '1.25rem', margin: 0 }}>Instructions Steps</h3>
              <span className="text-muted" style={{ fontSize: '0.75rem' }}>Drag handle to reorder</span>
            </div>
            <button type="button" className="btn btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }} onClick={addInstruction}>
              <Plus size={16} /> Add Step
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', paddingRight: '0.25rem' }}>
            {instructions.map((inst, idx) => {
              const { classNameExtra, ...dragRowProps } = getRowDragProps('instructions', idx);
              return (
                <div
                  key={inst._uid || idx}
                  className={classNameExtra}
                  style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}
                  {...dragRowProps}
                >
                  <button
                    type="button"
                    className="recipe-dnd-handle"
                    style={{ marginTop: '8px' }}
                    aria-label={`Drag instruction step ${idx + 1} to reorder`}
                    {...getHandleProps('instructions', idx)}
                  >
                    <GripVertical size={16} />
                  </button>
                  <span 
                    style={{ 
                      background: 'var(--primary-light)', 
                      color: 'var(--primary)', 
                      width: '28px', 
                      height: '28px', 
                      borderRadius: '50%', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      fontWeight: '700',
                      fontSize: '0.8rem',
                      marginTop: '6px',
                      flexShrink: 0 
                    }}
                  >
                    {idx + 1}
                  </span>
                  <textarea 
                    className="input-control" 
                    placeholder="Describe this step..." 
                    value={inst.instruction_text} 
                    onChange={(e) => handleInstructionChange(idx, e.target.value)}
                    style={{ flex: 1, minHeight: '60px', padding: '0.5rem 0.75rem' }}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flexShrink: 0 }}>
                    <button 
                      type="button" 
                      className="btn btn-outline" 
                      style={{ padding: '0.2rem 0.4rem', border: 'none' }}
                      onClick={() => moveInstruction(idx, 'up')}
                      disabled={idx === 0}
                      title="Move step up"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button 
                      type="button" 
                      className="btn btn-outline" 
                      style={{ padding: '0.2rem 0.4rem', border: 'none' }}
                      onClick={() => moveInstruction(idx, 'down')}
                      disabled={idx === instructions.length - 1}
                      title="Move step down"
                    >
                      <ArrowDown size={14} />
                    </button>
                  </div>
                  <button 
                    type="button" 
                    className="btn btn-outline" 
                    style={{ padding: '0.65rem', color: 'var(--danger)', marginTop: '4px', flexShrink: 0 }} 
                    onClick={() => removeInstruction(idx)}
                    title="Remove step"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '0.75rem 0', flexShrink: 0 }} />

      {/* Recipe Notes Section */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '0.5rem', flexShrink: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <h3 style={{ fontSize: '1.2rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              📝 Recipe Notes & Tips
            </h3>
            <p className="text-muted text-sm" style={{ margin: '0.2rem 0 0 0' }}>
              Add bullet points for tips, substitutions, serving suggestions, or dietary notes. Drag handle to reorder.
            </p>
          </div>
          <button type="button" className="btn btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }} onClick={addNote}>
            <Plus size={16} /> Add Bullet Note
          </button>
        </div>

        {notes.length === 0 ? (
          <div style={{ padding: '1rem', border: '1px dashed var(--border)', borderRadius: 'var(--radius)', textAlign: 'center', color: 'var(--muted-foreground)', fontSize: '0.875rem' }}>
            No notes added yet. Click <strong>"+ Add Bullet Note"</strong> to add notes or tips for this recipe.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', paddingRight: '0.25rem' }}>
            {notes.map((note, idx) => {
              const { classNameExtra, ...dragRowProps } = getRowDragProps('notes', idx);
              return (
                <div
                  key={note._uid || idx}
                  className={classNameExtra}
                  style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}
                  {...dragRowProps}
                >
                  <button
                    type="button"
                    className="recipe-dnd-handle"
                    aria-label={`Drag note ${idx + 1} to reorder`}
                    {...getHandleProps('notes', idx)}
                  >
                    <GripVertical size={16} />
                  </button>
                  <span style={{ fontSize: '1.4rem', color: 'var(--primary)', fontWeight: 'bold', lineHeight: 1, userSelect: 'none', flexShrink: 0 }}>•</span>
                  <input 
                    type="text" 
                    className="input-control" 
                    placeholder={`Note bullet point #${idx + 1} (e.g. Can substitute olive oil for butter, best served hot)...`} 
                    value={note.note_text} 
                    onChange={(e) => handleNoteChange(idx, e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <button 
                    type="button" 
                    className="btn btn-outline" 
                    style={{ padding: '0.55rem', color: 'var(--danger)', flexShrink: 0 }} 
                    onClick={() => removeNote(idx)}
                    title="Remove note"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </div>

      {/* Sticky / Always Present Modal Footer */}
      <div 
        className="modal-footer"
        style={{ 
          display: 'flex', 
          justifyContent: 'flex-end', 
          gap: '0.75rem', 
          padding: '1rem 1.5rem', 
          borderTop: '1px solid var(--border)', 
          background: 'var(--card, var(--bg-card))',
          flexShrink: 0
        }}
      >
        <button type="button" className="btn btn-outline" onClick={onCancel} disabled={loading}>
          <X size={18} /> Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={loading}>
          <Save size={18} /> {loading ? 'Saving...' : 'Save Recipe'}
        </button>
      </div>
    </form>
  );
}
