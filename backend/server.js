import dgram from 'dgram';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import csv from 'csv-parser';
import { fileURLToPath } from 'url';
import PizZip from 'pizzip';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { execSync } from 'child_process';

import {
  getDb,
  getSettings,
  saveSettings,
  getUserByUsername,
  getUserById,
  getAllUsers,
  createUser,
  updateUser,
  deleteUser,
  getAllRoles,
  getRoleById,
  createRole,
  updateRole,
  deleteRole,
  verifyPassword,
  getShoppingListsForUser,
  createShoppingList,
  renameShoppingList,
  deleteShoppingList,
  getShoppingListDetails,
  addRecipeToShoppingList,
  removeRecipeFromShoppingList,
  addCustomShoppingListItem,
  updateShoppingListItem,
  deleteShoppingListItem,
  shareShoppingList,
  removeShoppingListShare,
  clearShoppingListItems,
  getAllRecipes,
  getRecipeById,
  createRecipe,
  updateRecipe,
  deleteRecipe,
  toggleRecipeFavorite,
  getWeeklyMenu,
  saveCustomMeal,
  saveReusableTags,
  getCustomMeals,
  getAllProjects,
  getProjectById,
  createProject,
  updateProject,
  deleteProject,
  getAllTasks,
  getTaskById,
  createTask,
  updateTask,
  deleteTask,
  completeTask,
  startTimeLog,
  stopTimeLog,
  getActiveTimeLog,
  getTimeLogsForTask,
  createFocusSession,
  getFocusSessionsForUser,
  checkAndResetStreak,
  updateUserStreak,
  getReusableTags,
  clearWeeklyMenu,
  addWeeklyMenuEntry,
  updateWeeklyMenuEntry,
  deleteWeeklyMenuEntry,
  updateWeeklyMenu,
  getAllTemplates,
  getTemplateById,
  getDefaultTemplate,
  addTemplate,
  setDefaultTemplate,
  deleteTemplate,
  getAllLeftovers,
  createLeftover,
  deleteLeftover,
  getRecentRecipes,
  getAllInventory,
  getInventoryItemById,
  createInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
  deleteInventoryItemsBulk,
  updateInventoryItemsBulk,
  getAllBooks,
  getBookById,
  createBook,
  updateBook,
  deleteBook,
  bulkDeleteBooks,
  bulkArchiveBooks,
  bulkTagBooks,
  getRecentBooks,
  getReadingListForUser,
  addBookToReadingList,
  removeBookFromReadingList,
  getRandomRecommendation,
  getReadingLogsForUser,
  getBooksLogSummaryForUser,
  createReadingLogEntry,
  deleteReadingLogEntry,
  getReadingListsForUser,
  getReadingListById,
  createReadingList,
  updateReadingList,
  deleteReadingList,
  getReadingListItems,
  getSharedReadingList,
  addBookComment,
  getBookComments,
  deleteBookComment,
  addBookRecommendation,
  getRecommendationsForUser,
  deleteRecommendation,
  getLeftoverById,
  updateLeftover,
  saveUserPushToken,
  deleteUserPushToken,
  getUserPushTokens,
  createTvDeviceCode,
  getTvDeviceByCode,
  pairTvDevice,
  getTvDeviceStatus,
  pingTvDevice,
  getTvDevices,
  updateTvDevice,
  deleteTvDevice,
  saveUserLocationPoints,
  getLatestUserLocations,
  getUserLocationHistory,
  deleteUserLocations,
} from './db.js';

import { parseRecipeImage, parseIngredientLine } from './ocr.js';
import { initDefaultTemplate, renderRecipeDocx } from './templates.js';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.enable('trust proxy');

const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

// Generate custom signed token (session expires in 24 hours)
function generateToken(payload) {
  const payloadStr = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 24 * 60 * 60 * 1000 })).toString('base64');
  const signature = crypto.createHmac('sha256', JWT_SECRET).update(payloadStr).digest('hex');
  return `${payloadStr}.${signature}`;
}

// Verify custom signed token
function verifyToken(token) {
  try {
    const [payloadStr, signature] = token.split('.');
    if (!payloadStr || !signature) return null;
    const expectedSignature = crypto.createHmac('sha256', JWT_SECRET).update(payloadStr).digest('hex');
    if (signature !== expectedSignature) return null;
    const payload = JSON.parse(Buffer.from(payloadStr, 'base64').toString('utf8'));
    if (payload.exp < Date.now()) return null; // Expired
    return payload;
  } catch (error) {
    return null;
  }
}

// Authentication middleware
async function authenticate(req, res, next) {
  const apiKeyHeader = req.headers['x-api-key'];
  const apiKeyQuery = req.query.api_key;
  const apiKey = apiKeyHeader || apiKeyQuery;

  if (apiKey) {
    try {
      const settings = await getSettings();
      if (settings.api_key && settings.api_key === apiKey) {
        let user = await getUserById(1);
        if (!user) {
          const db = await getDb();
          const adminRow = await db.get(`
            SELECT u.id FROM users u 
            JOIN roles r ON u.role_id = r.id 
            WHERE r.name = 'Administrator' LIMIT 1
          `);
          if (adminRow) {
            user = await getUserById(adminRow.id);
          }
        }
        if (!user) {
          return res.status(401).json({ error: 'Administrator user not found' });
        }
        
        let permissions = {};
        if (user.role_permissions) {
          try {
            permissions = JSON.parse(user.role_permissions);
          } catch (e) {
            console.error('Failed to parse role permissions:', e);
          }
        }
        
        req.user = {
          id: user.id,
          username: user.username,
          display_name: user.display_name || user.username,
          role_name: user.role_name,
          primary_color: user.primary_color || '#2c3e50',
          theme: user.theme || 'system',
          auth_provider: user.auth_provider || 'local',
          calendar_guid: user.calendar_guid || '',
          calendar_sync_mappings: user.calendar_sync_mappings ? JSON.parse(user.calendar_sync_mappings) : {},
          timezone: user.timezone || 'US/New_York',
          birthday: user.birthday || '',
          phone: user.phone || '',
          email: user.email || '',
          picture_url: user.picture_url || '',
          navbar_bg: user.navbar_bg || '',
          navbar_opacity: user.navbar_opacity !== null && user.navbar_opacity !== undefined ? user.navbar_opacity : 0.75,
          app_bg: user.app_bg || '',
          theme_info_cards: user.theme_info_cards !== null && user.theme_info_cards !== undefined ? user.theme_info_cards : 0,
          text_color: user.text_color || 'white',
          dynamic_text_color: user.dynamic_text_color !== null && user.dynamic_text_color !== undefined ? user.dynamic_text_color : 0,
          permissions
        };
        return next();
      } else {
        if (!verifyToken(apiKey) && !req.headers['authorization'] && !req.query.token) {
          return res.status(401).json({ error: 'Invalid API Key' });
        }
      }
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  let token = null;
  const authHeader = req.headers['authorization'];
  if (authHeader) {
    token = authHeader.split(' ')[1];
  } else if (req.query.token) {
    token = req.query.token;
  } else if (apiKey && verifyToken(apiKey)) {
    token = apiKey;
  }

  if (!token) return res.status(401).json({ error: 'Authorization header or token missing' });

  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: 'Invalid or expired token' });

  try {
    const user = await getUserById(payload.id);
    if (!user) return res.status(401).json({ error: 'User not found' });
    
    // Parse role permissions
    let permissions = {};
    if (user.role_permissions) {
      try {
        permissions = JSON.parse(user.role_permissions);
      } catch (e) {
        console.error('Failed to parse role permissions:', e);
      }
    }
    
    req.user = {
      id: user.id,
      username: user.username,
      display_name: user.display_name || user.username,
      role_name: user.role_name,
      primary_color: user.primary_color || '#2c3e50',
      theme: user.theme || 'system',
      auth_provider: user.auth_provider || 'local',
      calendar_guid: user.calendar_guid || '',
      calendar_sync_mappings: user.calendar_sync_mappings ? JSON.parse(user.calendar_sync_mappings) : {},
      timezone: user.timezone || 'US/New_York',
      birthday: user.birthday || '',
      phone: user.phone || '',
      email: user.email || '',
      picture_url: user.picture_url || '',
      navbar_bg: user.navbar_bg || '',
      navbar_opacity: user.navbar_opacity !== null && user.navbar_opacity !== undefined ? user.navbar_opacity : 0.75,
      app_bg: user.app_bg || '',
      theme_info_cards: user.theme_info_cards !== null && user.theme_info_cards !== undefined ? user.theme_info_cards : 0,
      text_color: user.text_color || 'white',
      dynamic_text_color: user.dynamic_text_color !== null && user.dynamic_text_color !== undefined ? user.dynamic_text_color : 0,
      permissions
    };
    next();
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

// Timezone normalizer for Microsoft Graph API
function normalizeTimezone(tz) {
  const mapping = {
    'US/New_York': 'America/New_York',
    'US/Eastern': 'America/New_York',
    'US/Central': 'America/Chicago',
    'US/Mountain': 'America/Denver',
    'US/Pacific': 'America/Los_Angeles',
    'US/Alaska': 'America/Anchorage',
    'US/Hawaii': 'Pacific/Honolulu'
  };
  return mapping[tz] || tz || 'America/New_York';
}

// Timezone-aware helper to calculate remaining days until a billing date string (YYYY-MM-DD)
function getDaysRemaining(nextBillingDateStr, userTimezone = 'America/New_York') {
  if (!nextBillingDateStr) return null;
  
  try {
    const [year, month, day] = nextBillingDateStr.split('-').map(Number);
    const now = new Date();
    
    // Format current date components in user's timezone
    const tzTodayStr = new Intl.DateTimeFormat('en-US', {
      timeZone: normalizeTimezone(userTimezone),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now);
    
    const [tMonth, tDay, tYear] = tzTodayStr.split('/').map(Number);
    
    const targetDate = new Date(year, month - 1, day);
    const todayAtMidnight = new Date(tYear, tMonth - 1, tDay);
    
    const diffTime = targetDate - todayAtMidnight;
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  } catch (error) {
    console.error('Error calculating days remaining:', error);
    return null;
  }
}

// Timezone-aware helper to get today's date in YYYY-MM-DD format
function getTzTodayStr(userTimezone = 'America/New_York') {
  try {
    const now = new Date();
    const tzTodayStr = new Intl.DateTimeFormat('en-US', {
      timeZone: normalizeTimezone(userTimezone),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now);
    const [tMonth, tDay, tYear] = tzTodayStr.split('/').map(Number);
    const m = String(tMonth).padStart(2, '0');
    const d = String(tDay).padStart(2, '0');
    return `${tYear}-${m}-${d}`;
  } catch (error) {
    console.error('Error getting timezone today string:', error);
    const fallback = new Date();
    const y = fallback.getFullYear();
    const m = String(fallback.getMonth() + 1).padStart(2, '0');
    const d = String(fallback.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

// Recurrence-aware helper to calculate the next billing date (preserving the target day or capping to month-end)
function getNextBillingDate(dateStr, billingCycle) {
  try {
    const [year, month, day] = dateStr.split('-').map(Number);
    if (billingCycle === 'annual') {
      let nextYear = year + 1;
      let nextMonth = month;
      let nextDay = day;
      if (month === 2 && day === 29) {
        const isLeap = (nextYear % 4 === 0 && nextYear % 100 !== 0) || (nextYear % 400 === 0);
        if (!isLeap) {
          nextDay = 28;
        }
      }
      const m = String(nextMonth).padStart(2, '0');
      const d = String(nextDay).padStart(2, '0');
      return `${nextYear}-${m}-${d}`;
    } else {
      // monthly
      let nextMonth = month + 1;
      let nextYear = year;
      if (nextMonth > 12) {
        nextMonth = 1;
        nextYear += 1;
      }
      const maxDays = new Date(nextYear, nextMonth, 0).getDate();
      let nextDay = day;
      if (nextDay > maxDays) {
        nextDay = maxDays;
      }
      const m = String(nextMonth).padStart(2, '0');
      const d = String(nextDay).padStart(2, '0');
      return `${nextYear}-${m}-${d}`;
    }
  } catch (error) {
    console.error('Error calculating next billing date:', error);
    return dateStr;
  }
}

// Normalizes any datetime string to YYYY-MM-DDTHH:mm format (minute precision)
function formatToMinutes(dtStr) {
  if (!dtStr) return '';
  return dtStr.includes('T') ? dtStr.substring(0, 16) : dtStr;
}



// Helper to retrieve a valid M365 access token from database, refreshing silently if expired
async function getValidM365Token(userId) {
  const user = await getUserById(userId);
  if (!user || !user.m365_access_token) return null;
  
  const now = Date.now();
  if (user.m365_token_expires_at && user.m365_token_expires_at > now + 120000) {
    return user.m365_access_token;
  }
  
  if (user.m365_refresh_token) {
    try {
      const settings = await getSettings();
      const tokenUrl = `https://login.microsoftonline.com/${settings.oidc_tenant_id}/oauth2/v2.0/token`;
      const tokenBody = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: user.m365_refresh_token,
        client_id: settings.oidc_client_id,
        client_secret: settings.oidc_client_secret,
        scope: 'offline_access https://graph.microsoft.com/Calendars.ReadWrite https://graph.microsoft.com/Tasks.ReadWrite'
      });
      
      const res = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString()
      });
      
      if (res.ok) {
        const data = await res.json();
        const accessToken = data.access_token;
        const refreshToken = data.refresh_token || user.m365_refresh_token;
        const expiresAt = Date.now() + (data.expires_in * 1000);
        
        const db = await getDb();
        await db.run(
          'UPDATE users SET m365_access_token = ?, m365_refresh_token = ?, m365_token_expires_at = ? WHERE id = ?',
          [accessToken, refreshToken || null, expiresAt, userId]
        );
        return accessToken;
      }
    } catch (err) {
      console.error('Error refreshing M365 token:', err);
    }
  }
  return null;
}

// Permission checking helper factory
function requirePermission(func, level) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthenticated' });
    
    // Administrator role always has full access to all features
    if (req.user.role_name === 'Administrator' || req.user.role_name === 'admin' || req.user.id === 1) {
      return next();
    }

    const perms = req.user.permissions || {};
    let userPerm = perms[func];
    
    if (func === 'users') {
      userPerm = perms.settings_users || perms.users;
    } else if (func === 'roles') {
      userPerm = perms.settings_roles || perms.roles;
    }
    
    if (level === 'full' && userPerm !== 'full') {
      return res.status(403).json({ error: `Permission denied. Full access required for ${func}.` });
    }
    if (level === 'read' && userPerm !== 'full' && userPerm !== 'read') {
      return res.status(403).json({ error: `Permission denied. Read access required for ${func}.` });
    }
    
    next();
  };
}

// Send a notification via configured channels
async function sendNotification(title, body, eventType) {
  try {
    const db = await getDb();
    
    await db.run(
      'INSERT INTO notification_logs (title, body, event_type) VALUES (?, ?, ?)',
      [title, body, eventType]
    );

    const settings = await getSettings();
    const appName = settings.app_name || 'Home Hub';

    // Map setting toggles
    const toggleMapping = {
      'System Alert': 'notify_system_alert',
      'User Managed': 'notify_user_managed',
      'Subscription Due Today': 'notify_subscription_due_today',
      'Bill Due Today': 'notify_bill_due_today',
      'Recipe Added': 'notify_recipe_added',
      'Recipe Deleted': 'notify_recipe_deleted',
      'Meal Plan Updated': 'notify_meal_plan_updated',
      'Meal Added to Leftovers': 'notify_leftovers_added',
      'Leftovers Expiring': 'notify_leftovers_expiring',
      'Inventory Item Expiring': 'notify_inventory_expiring',
      'Book Added': 'notify_book_added',
      'Book Deleted': 'notify_book_deleted',
      'Log Entry Added': 'notify_log_added',
      'Book Started': 'notify_book_started',
      'Book Completed': 'notify_book_completed'
    };

    const settingKey = toggleMapping[eventType] || 'notify_system_alert';
    if (settings[settingKey] !== 'true') {
      return;
    }

    console.log(`Dispatching notification "${title}": ${body}`);

    // SMTP Email
    if (settings.notify_smtp_host && settings.notify_smtp_to) {
      try {
        const isSecure = settings.notify_smtp_secure === 'true';
        const transporter = nodemailer.createTransport({
          host: settings.notify_smtp_host,
          port: parseInt(settings.notify_smtp_port, 10) || 587,
          secure: isSecure,
          auth: settings.notify_smtp_user ? {
            user: settings.notify_smtp_user,
            pass: settings.notify_smtp_pass || ''
          } : undefined
        });

        await transporter.sendMail({
          from: settings.notify_smtp_from || settings.notify_smtp_user || 'no-reply@baseapp.local',
          to: settings.notify_smtp_to,
          subject: `[${appName}] ${title}`,
          text: body
        });
        console.log('SMTP email notification sent.');
      } catch (err) {
        console.error('SMTP email error:', err.message);
      }
    }

    // Discord Webhook
    if (settings.notify_discord_webhook_url) {
      try {
        const res = await fetch(settings.notify_discord_webhook_url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: `**[${appName}] ${title}**\n${body}`
          })
        });
      } catch (err) {
        console.error('Discord error:', err.message);
      }
    }

    // General Webhook
    if (settings.notify_webhook_url) {
      try {
        const payload = JSON.stringify({
          title,
          body,
          event_type: eventType,
          timestamp: new Date().toISOString()
        });

        const headers = { 'Content-Type': 'application/json' };
        
        if (settings.notify_webhook_secret) {
          const signature = crypto
            .createHmac('sha256', settings.notify_webhook_secret)
            .update(payload)
            .digest('hex');
          headers['X-Signature'] = signature;
        }

        await fetch(settings.notify_webhook_url, {
          method: 'POST',
          headers,
          body: payload
        });
      } catch (err) {
        console.error('Webhook error:', err.message);
      }
    }

  } catch (error) {
    console.error('Notification engine error:', error.message);
  }
}

async function checkExpiringItems() {
  try {
    const db = await getDb();
    const settings = await getSettings();

    // 1. Process Expiring Leftovers
    if (settings.notify_leftovers_expiring === 'true') {
      const daysThreshold = parseInt(settings.notify_leftovers_expiry_days, 10) || 2;
      
      const targetDate = new Date();
      targetDate.setDate(targetDate.getDate() + daysThreshold);
      const targetDateStr = targetDate.toISOString().split('T')[0];
      const todayStr = new Date().toISOString().split('T')[0];

      const expiringLeftovers = await db.all(
        'SELECT * FROM leftovers WHERE expiration_date <= ? AND expiration_date >= ?',
        [targetDateStr, todayStr]
      );

      for (const leftover of expiringLeftovers) {
        const logCheck = await db.get(
          "SELECT COUNT(*) as cnt FROM notification_logs WHERE event_type = 'Leftovers Expiring' AND body LIKE ? AND datetime(created_at) > datetime('now', '-1 day')",
          [`%"${leftover.name}"%`]
        );

        if (logCheck.cnt === 0) {
          const diffTime = new Date(leftover.expiration_date) - new Date(todayStr);
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          const daysText = diffDays === 0 ? 'today' : `in ${diffDays} day(s)`;
          
          await sendNotification(
            'Leftovers Expiring',
            `The leftover "${leftover.name}" is expiring ${daysText} (expiration date: ${leftover.expiration_date}).`,
            'Leftovers Expiring'
          );
        }
      }
    }

    // 2. Process Expiring Inventory Items
    if (settings.notify_inventory_expiring === 'true') {
      const daysThreshold = parseInt(settings.notify_inventory_expiry_days, 10) || 3;
      
      const targetDate = new Date();
      targetDate.setDate(targetDate.getDate() + daysThreshold);
      const targetDateStr = targetDate.toISOString().split('T')[0];
      const todayStr = new Date().toISOString().split('T')[0];

      const expiringInventory = await db.all(
        'SELECT * FROM inventory WHERE expiration_date <= ? AND expiration_date >= ?',
        [targetDateStr, todayStr]
      );

      for (const item of expiringInventory) {
        const logCheck = await db.get(
          "SELECT COUNT(*) as cnt FROM notification_logs WHERE event_type = 'Inventory Item Expiring' AND body LIKE ? AND datetime(created_at) > datetime('now', '-1 day')",
          [`%"${item.title}"%`]
        );

        if (logCheck.cnt === 0) {
          const diffTime = new Date(item.expiration_date) - new Date(todayStr);
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          const daysText = diffDays === 0 ? 'today' : `in ${diffDays} day(s)`;

          await sendNotification(
            'Inventory Item Expiring',
            `The inventory item "${item.title}" is expiring ${daysText} (expiration date: ${item.expiration_date}).`,
            'Inventory Item Expiring'
          );
        }
      }
    }

  } catch (error) {
    console.error('Error checking expiring items:', error.message);
  }
}


// Enable CORS and JSON body parser
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// ============================================================================
// UNIFIED REAL-TIME BACKEND API & EVENT STREAM (Web App + Android App)
// ============================================================================
let unifiedStateRevision = 1;
let lastUnifiedMutation = {
  revision: 1,
  domain: 'system',
  resource: 'init',
  webTabs: [],
  method: 'INIT',
  path: '/api/unified/state',
  originClientId: 'server',
  timestamp: new Date().toISOString(),
};
const unifiedSseClients = new Set();

function classifyUnifiedMutation(reqPath = '') {
  const p = String(reqPath || '').toLowerCase();
  if (p.includes('/contacts')) {
    return { domain: 'people', resource: 'contacts', webTabs: ['contacts', 'birthdays', 'home', 'dashboard'] };
  }
  if (p.includes('/health-logs') || p.includes('/medications') || p.includes('/appointments')) {
    return { domain: 'people', resource: 'health', webTabs: ['health', 'home', 'dashboard'] };
  }
  if (p.includes('/pets')) {
    return { domain: 'people', resource: 'pets', webTabs: ['pets', 'home', 'dashboard'] };
  }
  if (p.includes('/locations') || p.includes('/family-track') || p.includes('/users/location')) {
    return { domain: 'people', resource: 'locations', webTabs: ['family_tracker', 'home', 'dashboard'] };
  }
  if (p.includes('/focusflow/projects')) {
    return { domain: 'plans', resource: 'focus_areas', webTabs: ['focus_areas', 'todo', 'home', 'dashboard'] };
  }
  if (p.includes('/focusflow/routines')) {
    return { domain: 'plans', resource: 'routines', webTabs: ['routines', 'home', 'dashboard'] };
  }
  if (p.includes('/focusflow/habits')) {
    return { domain: 'plans', resource: 'habits', webTabs: ['habits', 'home', 'dashboard'] };
  }
  if (p.includes('/focusflow/tasks') || p.includes('/todo') || p === '/api/tasks' || p.startsWith('/api/tasks/')) {
    return { domain: 'plans', resource: 'tasks', webTabs: ['todo', 'focus', 'home', 'dashboard'] };
  }
  if (p.includes('/calendar')) {
    return { domain: 'plans', resource: 'calendar', webTabs: ['calendar', 'home', 'dashboard'] };
  }
  if (p.includes('/housekeeping')) {
    return { domain: 'household', resource: 'chores', webTabs: ['housekeeping', 'home', 'dashboard'] };
  }
  if (p.includes('/shopping-lists')) {
    return { domain: 'household', resource: 'shopping', webTabs: ['shopping', 'inventory', 'home', 'dashboard'] };
  }
  if (p.includes('/recipes') || p.includes('/cookbook')) {
    return { domain: 'household', resource: 'recipes', webTabs: ['recipes', 'planner', 'home', 'dashboard'] };
  }
  if (p.includes('/menu') || p.includes('/meals') || p.includes('/meal-plan')) {
    return { domain: 'household', resource: 'meals', webTabs: ['planner', 'home', 'dashboard'] };
  }
  if (p.includes('/inventory') || p.includes('/pantry')) {
    return { domain: 'household', resource: 'inventory', webTabs: ['inventory', 'shopping', 'home', 'dashboard'] };
  }
  if (p.includes('/leftovers')) {
    return { domain: 'household', resource: 'leftovers', webTabs: ['leftovers', 'planner', 'home', 'dashboard'] };
  }
  if (p.includes('/bills')) {
    return { domain: 'finance', resource: 'bills', webTabs: ['bills', 'money', 'home', 'dashboard'] };
  }
  if (p.includes('/subscriptions')) {
    return { domain: 'finance', resource: 'subscriptions', webTabs: ['subscriptions', 'money', 'home', 'dashboard'] };
  }
  if (p.includes('/monarch') || p.includes('/money')) {
    return { domain: 'finance', resource: 'monarch', webTabs: ['money', 'bills', 'subscriptions', 'home', 'dashboard'] };
  }
  if (p.includes('/books') || p.includes('/reading-list') || p.includes('/reading-log')) {
    return { domain: 'library', resource: 'books', webTabs: ['library', 'reading_list', 'reading_log', 'home', 'dashboard'] };
  }
  if (p.includes('/games')) {
    return { domain: 'entertainment', resource: 'games', webTabs: ['games', 'home', 'dashboard'] };
  }
  if (p.includes('/users')) {
    return { domain: 'people', resource: 'users', webTabs: ['profile', 'settings', 'family_tracker', 'home', 'dashboard'] };
  }
  return { domain: 'general', resource: 'general', webTabs: ['home', 'dashboard'] };
}

function broadcastUnifiedMutation(meta = {}) {
  unifiedStateRevision += 1;
  lastUnifiedMutation = {
    revision: unifiedStateRevision,
    domain: meta.domain || 'general',
    resource: meta.resource || 'general',
    webTabs: Array.isArray(meta.webTabs) ? meta.webTabs : ['home'],
    method: meta.method || 'POST',
    path: meta.path || '/api/unified/state',
    originClientId: meta.originClientId || '',
    timestamp: new Date().toISOString(),
  };

  const payloadStr = `data: ${JSON.stringify({
    type: 'mutation',
    ...lastUnifiedMutation,
  })}\n\n`;

  for (const clientRes of unifiedSseClients) {
    try {
      clientRes.write(payloadStr);
    } catch (e) {
      unifiedSseClients.delete(clientRes);
    }
  }
}

// Intercept all mutating /api/* calls and broadcast real-time change events
app.use('/api', (req, res, next) => {
  const method = (req.method || 'GET').toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    return next();
  }
  const cleanPath = (req.originalUrl || req.url || '').split('?')[0];
  const lowerPath = cleanPath.toLowerCase();
  // Skip non-data auth/ping/proxy routes
  if (
    lowerPath.startsWith('/api/auth/') ||
    lowerPath.startsWith('/api/tv/ping') ||
    lowerPath.startsWith('/api/tv/request-code') ||
    lowerPath.startsWith('/api/family-proxy') ||
    lowerPath.startsWith('/api/monarch/test')
  ) {
    return next();
  }

  res.on('finish', () => {
    if (res.statusCode >= 200 && res.statusCode < 400) {
      const classified = classifyUnifiedMutation(cleanPath);
      const originClientId = String(req.headers['x-client-id'] || req.query.client_id || '');
      broadcastUnifiedMutation({
        ...classified,
        method,
        path: cleanPath,
        originClientId,
      });
    }
  });
  next();
});

// GET /api/unified/version - Fast real-time revision check for Web & Android apps
app.get(['/api/unified/version', '/api/events/version'], authenticate, (req, res) => {
  recordCompanionPresence(req.user, req);
  res.json({
    revision: unifiedStateRevision,
    lastMutation: lastUnifiedMutation,
    serverTime: new Date().toISOString(),
  });
});

// GET /api/unified/stream - Server-Sent Events (SSE) real-time push stream for Web & Android apps
app.get(['/api/unified/stream', '/api/events/stream'], authenticate, (req, res) => {
  recordCompanionPresence(req.user, req);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  unifiedSseClients.add(res);

  // Immediately push current revision state upon connection
  res.write(
    `data: ${JSON.stringify({
      type: 'connected',
      revision: unifiedStateRevision,
      lastMutation: lastUnifiedMutation,
      serverTime: new Date().toISOString(),
    })}\n\n`
  );

  // Keepalive heartbeat every 20 seconds
  const heartbeatInterval = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch (e) {
      clearInterval(heartbeatInterval);
      unifiedSseClients.delete(res);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeatInterval);
    unifiedSseClients.delete(res);
  });
});

// Helper to normalize grocery category for unified state
function normalizeUnifiedGroceryCategory(raw = '', itemName = '') {
  const checkStr = `${raw || ''} ${itemName || ''}`.toLowerCase().trim();
  if (!checkStr) return 'Pantry';
  if (
    checkStr.includes('produce') ||
    checkStr.includes('fruit') ||
    checkStr.includes('veg') ||
    checkStr.includes('fresh') ||
    checkStr.includes('apple') ||
    checkStr.includes('banana') ||
    checkStr.includes('spinach') ||
    checkStr.includes('avocado') ||
    checkStr.includes('berry') ||
    checkStr.includes('onion') ||
    checkStr.includes('garlic') ||
    checkStr.includes('tomato') ||
    checkStr.includes('salad')
  )
    return 'Produce';
  if (
    checkStr.includes('dairy') ||
    checkStr.includes('egg') ||
    checkStr.includes('cheese') ||
    checkStr.includes('milk') ||
    checkStr.includes('yogurt') ||
    checkStr.includes('butter') ||
    checkStr.includes('cream')
  )
    return 'Dairy & Eggs';
  if (
    checkStr.includes('meat') ||
    checkStr.includes('seafood') ||
    checkStr.includes('poultry') ||
    checkStr.includes('beef') ||
    checkStr.includes('fish') ||
    checkStr.includes('chicken') ||
    checkStr.includes('pork') ||
    checkStr.includes('steak') ||
    checkStr.includes('deli')
  )
    return 'Meat & Seafood';
  if (
    checkStr.includes('bakery') ||
    checkStr.includes('bread') ||
    checkStr.includes('bagel') ||
    checkStr.includes('pastry') ||
    checkStr.includes('tortilla') ||
    checkStr.includes('croissant') ||
    checkStr.includes('bun')
  )
    return 'Bakery';
  if (
    checkStr.includes('frozen') ||
    checkStr.includes('ice cream') ||
    checkStr.includes('freezer') ||
    checkStr.includes('pizza') ||
    checkStr.includes('waffle')
  )
    return 'Frozen';
  if (
    checkStr.includes('snack') ||
    checkStr.includes('candy') ||
    checkStr.includes('chip') ||
    checkStr.includes('cookie') ||
    checkStr.includes('cracker') ||
    checkStr.includes('nuts') ||
    checkStr.includes('chocolate')
  )
    return 'Snacks';
  if (
    checkStr.includes('house') ||
    checkStr.includes('clean') ||
    checkStr.includes('paper') ||
    checkStr.includes('soap') ||
    checkStr.includes('detergent') ||
    checkStr.includes('bath') ||
    checkStr.includes('laundry') ||
    checkStr.includes('trash') ||
    checkStr.includes('shampoo')
  )
    return 'Household';
  return 'Pantry';
}

// Track active Android Companion / Family Tracker connections in real time
const companionPresenceByUserId = new Map();

function recordCompanionPresence(user, req, extra = {}) {
  if (!user || !user.id) return;
  const clientId = String(req?.headers?.['x-client-id'] || req?.query?.client_id || extra.clientId || '');
  const isCompanion =
    clientId.startsWith('android_') ||
    Boolean(extra.forceCompanion);
  if (!isCompanion) return;

  const existing = companionPresenceByUserId.get(Number(user.id)) || {};
  companionPresenceByUserId.set(Number(user.id), {
    userId: Number(user.id),
    username: user.username,
    displayName: user.display_name || user.username,
    clientId: clientId || existing.clientId || 'android',
    platform: extra.platform || existing.platform || 'android',
    trackingEnabled:
      extra.trackingEnabled !== undefined
        ? Boolean(extra.trackingEnabled)
        : (existing.trackingEnabled ?? true),
    permissionStatus: extra.permissionStatus || existing.permissionStatus || 'granted',
    lastSeenAt: new Date().toISOString(),
  });
}

function enrichLocationsWithCompanionPresence(usersList = []) {
  const nowMs = Date.now();
  return (usersList || []).map((u) => {
    const presence = companionPresenceByUserId.get(Number(u.user_id || u.id));
    const presenceAgeSec = presence?.lastSeenAt
      ? (nowMs - new Date(presence.lastSeenAt).getTime()) / 1000
      : Infinity;
    const locTimeStr = u.updated_at || u.recorded_at;
    const locAgeSec = locTimeStr ? (nowMs - new Date(locTimeStr).getTime()) / 1000 : Infinity;
    const isAppConnected = presenceAgeSec <= 300 || locAgeSec <= 600;
    const hasLoc = Boolean(
      u.has_location &&
        u.latitude !== null &&
        u.latitude !== undefined &&
        u.longitude !== null &&
        u.longitude !== undefined
    );
    const lastActiveAt =
      presence?.lastSeenAt && (!locTimeStr || presence.lastSeenAt > locTimeStr)
        ? presence.lastSeenAt
        : locTimeStr || null;

    return {
      ...u,
      has_location: hasLoc,
      is_app_connected: isAppConnected,
      tracking_enabled: presence ? Boolean(presence.trackingEnabled) : hasLoc,
      permission_status: presence?.permissionStatus || (hasLoc ? 'granted' : 'prompt'),
      last_active_at: lastActiveAt,
      connection_status: isAppConnected
        ? hasLoc
          ? 'connected_gps'
          : 'connected_no_gps'
        : hasLoc
        ? 'location_cached'
        : 'offline',
    };
  });
}

// GET /api/unified/state - Authoritative real-time state snapshot for both Web App and Android App
app.get('/api/unified/state', authenticate, async (req, res) => {
  try {
    recordCompanionPresence(req.user, req);
    const db = await getDb();
    const userId = req.user?.id || 1;
    const todayStr = getTzTodayStr(req.user?.timezone || 'America/New_York');

    // 1. Household Members & Users Map
    let members = [];
    const usersMap = new Map();
    try {
      const allUsers = await getAllUsers();
      members = (allUsers || []).map((u) => {
        const displayName = u.display_name || u.username || `Member ${u.id}`;
        usersMap.set(Number(u.id), { displayName, username: u.username });
        const roleStr = String(u.role_name || '').toLowerCase();
        const normalizedRole =
          roleStr.includes('admin') || Number(u.id) === 1
            ? 'admin'
            : roleStr.includes('kid') || roleStr.includes('child')
            ? 'kid'
            : 'member';
        return {
          id: String(u.id),
          username: u.username,
          name: displayName,
          display_name: displayName,
          role: normalizedRole,
          role_name: u.role_name,
          avatar: displayName.charAt(0).toUpperCase(),
          picture_url: u.picture_url || '',
          color: u.primary_color || '#3b82f6',
          primary_color: u.primary_color || '#3b82f6',
          email: u.email || '',
          phone: u.phone || '',
          birthday: u.birthday || '',
        };
      });
    } catch (e) {
      console.warn('Unified state members warning:', e.message);
    }

    // 2. Locations (Family Tracker)
    let locations = [];
    try {
      const latestLocations = await getLatestUserLocations();
      locations = enrichLocationsWithCompanionPresence(latestLocations);
    } catch (e) {
      console.warn('Unified state locations warning:', e.message);
    }

    // 3. People (Contacts, Birthdays, Health, Pets)
    const people = {
      contacts: [],
      birthdays: [],
      health: [],
      pets: [],
    };
    try {
      const rawContacts = await db.all('SELECT * FROM contacts ORDER BY name ASC');
      const rawImportantDates = await db.all('SELECT * FROM contact_important_dates ORDER BY date ASC');
      const datesByContact = new Map();
      for (const d of rawImportantDates || []) {
        const cId = Number(d.contact_id);
        if (!datesByContact.has(cId)) datesByContact.set(cId, []);
        datesByContact.get(cId).push(d);
      }

      people.contacts = (rawContacts || []).map((c) => {
        const impDates = datesByContact.get(Number(c.id)) || [];
        return {
          ...c,
          id: String(c.id),
          name: c.name || 'Contact',
          relationship: c.relationship || 'Family',
          phone: c.phone || '',
          email: c.email || '',
          birthday: c.birthday || undefined,
          address: c.address || '',
          notes: c.notes || '',
          isEmergency: Boolean(c.is_emergency),
          is_emergency: c.is_emergency ? 1 : 0,
          isPinned: Boolean(c.is_pinned),
          is_pinned: c.is_pinned ? 1 : 0,
          important_dates: impDates,
        };
      });

      people.birthdays = people.contacts
        .filter((c) => c.birthday)
        .map((c) => ({
          id: `b_${c.id}`,
          contact_id: c.id,
          name: c.name,
          date: c.birthday,
          relationship: c.relationship,
          category: ['Family', 'Self', 'Spouse', 'Child', 'Parent', 'Sibling'].includes(c.relationship)
            ? 'Family'
            : 'Friends',
        }));
    } catch (e) {
      console.warn('Unified state contacts warning:', e.message);
    }

    try {
      const rawHealth = await db.all(`
        SELECT h.*, u.display_name as user_display_name, u.username as user_username
        FROM health_logs h
        LEFT JOIN users u ON h.user_id = u.id
        ORDER BY h.log_date DESC, h.id DESC
      `);
      people.health = (rawHealth || []).map((h) => {
        const memberName =
          h.member_name || h.user_display_name || h.user_username || 'Family Member';
        const type = h.record_type || (h.steps ? 'condition' : 'medication');
        const title =
          h.title || (h.mood ? `Mood: ${h.mood}` : `Log: ${h.log_date || 'Health Entry'}`);
        const detail =
          h.detail ||
          [
            h.steps ? `Steps: ${h.steps}` : '',
            h.sleep_hours ? `Sleep: ${h.sleep_hours}h` : '',
            h.water_ml ? `Water: ${h.water_ml}ml` : '',
            h.weight ? `Weight: ${h.weight}lbs` : '',
            h.notes ? `${h.notes}` : '',
          ]
            .filter(Boolean)
            .join(' • ') ||
          'Daily health record';
        return {
          ...h,
          id: String(h.id),
          memberName,
          member_name: memberName,
          type,
          record_type: type,
          title,
          detail,
          frequency: h.frequency || h.log_date || '',
        };
      });
    } catch (e) {
      console.warn('Unified state health warning:', e.message);
    }

    try {
      const rawPets = await db.all('SELECT * FROM pets ORDER BY name ASC');
      people.pets = (rawPets || []).map((p) => ({
        ...p,
        id: String(p.id),
        name: p.name || 'Pet',
        species: ['Dog', 'Cat', 'Bird', 'Fish'].includes(p.type) ? p.type : 'Other',
        type: p.type || 'Dog',
        breed: p.breed || '',
        birthDate: p.birthdate || '',
        birthdate: p.birthdate || '',
        vetContact: p.vet_phone || p.vet_contact || '',
        vet_contact: p.vet_phone || p.vet_contact || '',
        microchipNumber: p.microchip_number || '',
        microchip_number: p.microchip_number || '',
        notes: p.notes || '',
      }));
    } catch (e) {
      console.warn('Unified state pets warning:', e.message);
    }

    // 4. Plans (Tasks, Focus Areas, Routines, Habits, Calendar Events)
    const plans = {
      tasks: [],
      focusAreas: [],
      routines: [],
      habits: [],
      events: [],
    };
    try {
      // Auto-update tasks due today to status = 'today' if they are pending (matches GET /api/focusflow/tasks)
      await db.run(
        "UPDATE tasks SET status = 'today' WHERE user_id = ? AND due_date = ? AND status NOT IN ('completed', 'archived')",
        [userId, todayStr]
      );

      // Pull from the authoritative Family_App tasks dataset (tasks + projects + Housekeeping)
      const rawTasks = await getAllTasks(userId, {}, todayStr);
      const unifiedTasks = [];
      for (const t of rawTasks || []) {
        if (t.status === 'archived') continue;
        if (t.routine_id || t.habit_id || Number(t.is_micro_step) === 1) continue;

        const isCompleted =
          t.status === 'completed' || Boolean(t.is_completed) || Boolean(t.completed);
        const title = (t.title || 'Untitled Task').trim();
        const projectName = t.project_name || 'Inbox';
        unifiedTasks.push({
          ...t,
          id: String(t.id),
          title,
          priority: t.priority === 'urgent' || t.priority === 'high' ? 'high' : t.priority === 'low' ? 'low' : 'medium',
          raw_priority: t.priority || 'medium',
          estimatedMins: Number(t.estimated_time || 25),
          estimated_time: Number(t.estimated_time || 25),
          completed: isCompleted,
          project: projectName,
          project_name: projectName,
          isPinned: Boolean(t.is_pinned || t.status === 'today'),
          is_pinned: t.is_pinned || t.status === 'today' ? 1 : 0,
          dueDate: t.due_date || undefined,
          due_date: t.due_date || null,
          notes: t.description || '',
        });
      }
      plans.tasks = unifiedTasks;
    } catch (e) {
      console.warn('Unified state tasks warning:', e.message);
    }

    try {
      const rawProjects = await getAllProjects(userId);
      const allSchedules = await db.all('SELECT * FROM project_schedules ORDER BY day_of_week, start_time');
      const schedByProject = new Map();
      for (const s of allSchedules || []) {
        const pId = Number(s.project_id);
        if (!schedByProject.has(pId)) schedByProject.set(pId, []);
        schedByProject.get(pId).push(s);
      }

      plans.focusAreas = (rawProjects || []).map((p) => {
        const schedules = schedByProject.get(Number(p.id)) || [];
        const firstTimed = schedules.find((b) => b.start_time && b.end_time);
        const days = schedules.map((b) => Number(b.day_of_week));
        const workHours = p.schedule_enabled
          ? {
              enabled: true,
              startTime: firstTimed?.start_time || '09:00',
              endTime: firstTimed?.end_time || '17:00',
              days: days.length > 0 ? days : [1, 2, 3, 4, 5],
            }
          : undefined;
        return {
          ...p,
          id: String(p.id),
          title: p.name || 'Focus Area',
          name: p.name || 'Focus Area',
          description: p.description || '',
          tasksCount: Number(p.task_count || 0),
          task_count: Number(p.task_count || 0),
          color: p.color || '#10b981',
          icon: p.icon || 'Folder',
          schedule_enabled: Boolean(p.schedule_enabled),
          schedules,
          workHours,
        };
      });
    } catch (e) {
      console.warn('Unified state focusAreas warning:', e.message);
    }

    try {
      const rawRoutines = await db.all(
        'SELECT * FROM routines WHERE user_id = ? ORDER BY sort_order, created_at ASC',
        [userId]
      );
      plans.routines = await Promise.all(
        (rawRoutines || []).map(async (r) => {
          const rTasks = await db.all(
            'SELECT * FROM tasks WHERE routine_id = ? AND is_micro_step = 0 ORDER BY id ASC',
            [r.id]
          );
          const steps = await Promise.all(
            (rTasks || []).map(async (st) => {
              const taskLog = await db.get(
                'SELECT id FROM routine_task_logs WHERE task_id = ? AND completed_date = ?',
                [st.id, todayStr]
              );
              const isDone = Boolean(taskLog);
              return {
                ...st,
                id: String(st.id),
                text: st.title || '',
                title: st.title || '',
                done: isDone,
                completed: isDone,
                completed_today: isDone,
              };
            })
          );
          return {
            ...r,
            id: String(r.id),
            title: r.title || 'Routine',
            timeOfDay: r.time_of_day || 'Morning',
            time_of_day: r.time_of_day || 'Morning',
            tasks: steps,
            steps,
          };
        })
      );
    } catch (e) {
      console.warn('Unified state routines warning:', e.message);
    }

    try {
      const rawHabits = await db.all(
        'SELECT * FROM habits WHERE user_id = ? ORDER BY sort_order, created_at DESC',
        [userId]
      );
      plans.habits = await Promise.all(
        (rawHabits || []).map(async (h) => {
          const logs = await db.all(
            'SELECT completed_date FROM habit_logs WHERE habit_id = ? AND user_id = ? ORDER BY completed_date DESC',
            [h.id, userId]
          );
          const dateSet = new Set((logs || []).map((l) => l.completed_date));
          const completedToday = dateSet.has(todayStr);
          let streak = 0;
          const checkDate = new Date(todayStr + 'T12:00:00');
          if (!completedToday) checkDate.setDate(checkDate.getDate() - 1);
          while (true) {
            const ds = checkDate.toISOString().split('T')[0];
            if (dateSet.has(ds)) {
              streak++;
              checkDate.setDate(checkDate.getDate() - 1);
            } else {
              break;
            }
          }
          return {
            ...h,
            id: String(h.id),
            name: h.title || 'Habit',
            title: h.title || 'Habit',
            streak,
            completedToday,
            completed_today: completedToday,
            frequency: (h.target_frequency || h.frequency) === 'weekly' ? 'weekly' : 'daily',
            category: h.category || 'Personal',
            lastCompletedDate: logs?.[0]?.completed_date || undefined,
          };
        })
      );
    } catch (e) {
      console.warn('Unified state habits warning:', e.message);
    }

    try {
      const rawEvents = await db.all(
        'SELECT * FROM calendar_events WHERE start_time >= ? ORDER BY start_time ASC LIMIT 200',
        [`${todayStr}T00:00:00`]
      );
      plans.events = (rawEvents || []).map((e) => {
        const rawStart = String(e.start_time || '');
        const isAllDay = Boolean(e.all_day || !rawStart.includes(':'));
        let eventDate = todayStr;
        let eventTime = 'All Day';
        if (rawStart.includes('T')) {
          const [dPart, tPart] = rawStart.split('T');
          eventDate = dPart;
          if (tPart && !isAllDay) eventTime = tPart.substring(0, 5);
        } else if (rawStart.includes(' ')) {
          const [dPart, tPart] = rawStart.split(' ');
          eventDate = dPart;
          if (tPart && !isAllDay) eventTime = tPart.substring(0, 5);
        } else if (rawStart.includes('-')) {
          eventDate = rawStart;
        }
        return {
          ...e,
          id: String(e.id),
          title: e.title || 'Event',
          time: eventTime,
          endTime: e.end_time && e.end_time.includes('T') ? e.end_time.split('T')[1].substring(0, 5) : '',
          allDay: isAllDay,
          date: eventDate,
          category: e.event_type || 'Family',
          calendarId: 'events',
          calendarName: 'Events',
          calendarColor: e.color || '#10b981',
          location: e.location || '',
          memberIds: e.user_id ? [String(e.user_id)] : [],
          notes: e.description || '',
        };
      });
    } catch (e) {
      console.warn('Unified state events warning:', e.message);
    }

    // 5. Household (Chores, Shopping Lists & Items, Recipes, Meals, Inventory, Leftovers)
    const household = {
      chores: [],
      shoppingLists: [],
      shoppingItems: [],
      recipes: [],
      meals: [],
      inventory: [],
      leftovers: [],
    };

    try {
      const rawChores = await db.all(`
        SELECT t.*, u.username as assigned_username, u.display_name as assigned_display_name
        FROM housekeeping_tasks t
        LEFT JOIN users u ON t.assigned_to_user_id = u.id
        ORDER BY CASE WHEN t.status = 'pending' THEN 1 ELSE 2 END, t.due_date ASC
      `);
      household.chores = (rawChores || []).map((t) => {
        let assignee =
          t.assigned_display_name ||
          t.assigned_username ||
          (t.assigned_to_user_id && usersMap.get(Number(t.assigned_to_user_id))?.displayName) ||
          'Unassigned';
        if (!assignee || assignee === 'Family') assignee = 'Unassigned';
        return {
          ...t,
          id: String(t.id),
          title: t.title,
          assignedTo: assignee,
          recurrence: t.reoccurrence === 'none' ? 'as_needed' : t.reoccurrence || 'daily',
          completed: t.status === 'completed',
          dueTime: t.due_date ? t.due_date.split('T')[0] : undefined,
          iconName: 'Sparkles',
        };
      });
    } catch (e) {
      console.warn('Unified state chores warning:', e.message);
    }

    try {
      let lists = await getShoppingListsForUser(userId);
      if (!lists || lists.length === 0) {
        const newListId = await createShoppingList(userId, 'Household Shopping List', 0);
        lists = await getShoppingListsForUser(userId);
      }
      const mappedLists = [];
      const allShopItems = [];
      for (let i = 0; i < (lists || []).length; i++) {
        const l = lists[i];
        const details = await getShoppingListDetails(l.id, userId);
        const rawItems = details?.items || [];
        mappedLists.push({
          ...l,
          id: String(l.id),
          name: l.name || 'Shopping List',
          itemCount: rawItems.length,
          item_count: rawItems.length,
          isDefault: i === 0,
          ownerId: l.owner_id,
          ownerUsername: l.owner_username,
          permission: l.permission || 'owner',
          auto_add_inventory: l.auto_add_inventory,
        });
        for (const item of rawItems) {
          const rawAmount = item.amount ?? '';
          const unit = item.unit ? String(item.unit).trim() : '';
          const quantity = rawAmount ? `${rawAmount} ${unit}`.trim() : unit || '1';
          const itemName = String(item.name || 'Grocery Item').trim();
          allShopItems.push({
            ...item,
            id: String(item.id),
            listId: String(l.id),
            list_id: l.id,
            name: itemName,
            quantity,
            category: normalizeUnifiedGroceryCategory(item.department, itemName),
            checked: Boolean(item.is_checked),
            addedBy: 'Family App',
            urgent: false,
            createdAt: todayStr,
          });
        }
      }
      household.shoppingLists = mappedLists;
      household.shoppingItems = allShopItems;
    } catch (e) {
      console.warn('Unified state shopping warning:', e.message);
    }

    try {
      const rawRecipes = await getAllRecipes();
      household.recipes = (rawRecipes || []).map((r) => {
        const ingList = Array.isArray(r.ingredients)
          ? r.ingredients.map((i) =>
              typeof i === 'string'
                ? i
                : [i.amount, i.measurement, i.name].filter(Boolean).join(' ').trim()
            )
          : [];
        const instList = Array.isArray(r.instructions)
          ? r.instructions.map((s) => (typeof s === 'string' ? s : s.instruction_text || '')).filter(Boolean)
          : [];
        const notesText = Array.isArray(r.notes)
          ? r.notes.map((n) => (typeof n === 'string' ? n : n.note_text || '')).filter(Boolean).join('\n\n')
          : typeof r.notes === 'string'
          ? r.notes
          : '';
        const tagsArr = typeof r.tags === 'string' && r.tags.trim()
          ? r.tags.split(',').map((t) => t.trim()).filter(Boolean)
          : Array.isArray(r.tags)
          ? r.tags
          : [];
        return {
          ...r,
          id: String(r.id),
          title: r.title || 'Untitled Recipe',
          category: r.category || tagsArr[0] || 'Dinner',
          prepTime: r.prep_time ? (String(r.prep_time).endsWith('m') ? String(r.prep_time) : `${r.prep_time}m`) : '15m',
          cookTime: r.cook_time ? (String(r.cook_time).endsWith('m') ? String(r.cook_time) : `${r.cook_time}m`) : '20m',
          servings: Number(r.servings || 4),
          description: r.description || '',
          ingredients: ingList,
          raw_ingredients: r.ingredients,
          instructions: instList,
          raw_instructions: r.instructions,
          notes: notesText,
          raw_notes: r.notes,
          tags: tagsArr,
          imageUrl: r.image_path || undefined,
          isFavorite: Boolean(r.favorite),
        };
      });
    } catch (e) {
      console.warn('Unified state recipes warning:', e.message);
    }

    try {
      const rawMenuRows = await db.all(`
        SELECT wm.*, r.title as recipe_title, r.prep_time, r.cook_time, r.servings as recipe_servings,
               l.name as leftover_name
        FROM weekly_menu wm
        LEFT JOIN recipes r ON wm.recipe_id = r.id
        LEFT JOIN leftovers l ON wm.leftover_id = l.id
        ORDER BY wm.id ASC
      `);
      const recipesById = new Map(household.recipes.map((r) => [String(r.id), r]));
      const mealMap = new Map();
      for (const m of rawMenuRows || []) {
        const rawDay = m.day_of_week || 'Monday';
        const normalizedDay = rawDay.charAt(0).toUpperCase() + rawDay.slice(1).toLowerCase();
        const rawMealType = String(m.meal_type || 'Dinner').toLowerCase();
        const normalizedMealType = rawMealType.includes('break')
          ? 'Breakfast'
          : rawMealType.includes('lunch')
          ? 'Lunch'
          : rawMealType.includes('snack')
          ? 'Snack'
          : 'Dinner';
        const recipeIdStr = m.recipe_id ? String(m.recipe_id) : undefined;
        const matchedRecipe = recipeIdStr ? recipesById.get(recipeIdStr) : undefined;
        const mealTitle =
          m.custom_meal ||
          m.recipe_title ||
          m.leftover_name ||
          (matchedRecipe ? matchedRecipe.title : undefined) ||
          (typeof m.tags === 'string' && m.tags.trim() ? m.tags.trim() : undefined) ||
          'Family Meal';
        const assignedName = m.assigned_people || 'Family';
        const mappedMeal = {
          ...m,
          id: String(m.id),
          day: normalizedDay,
          mealType: normalizedMealType,
          title: mealTitle,
          recipeId: recipeIdStr,
          recipeName: matchedRecipe ? matchedRecipe.title : m.recipe_title || undefined,
          prepTime: matchedRecipe ? matchedRecipe.prepTime : undefined,
          cookTime: matchedRecipe ? matchedRecipe.cookTime : undefined,
          servings: m.servings ? Number(m.servings) : matchedRecipe ? matchedRecipe.servings : 4,
          ingredients: matchedRecipe ? matchedRecipe.ingredients : [],
          isCooked: false,
          assignedMemberId: '1',
          assignedMemberName: assignedName,
          assignedTo: assignedName,
          week_start: m.week_start || undefined,
        };
        mealMap.set(`${mappedMeal.week_start || ''}_${normalizedDay.toLowerCase()}_${normalizedMealType.toLowerCase()}`, mappedMeal);
      }
      household.meals = Array.from(mealMap.values());
    } catch (e) {
      console.warn('Unified state meals warning:', e.message);
    }

    try {
      const rawInv = await getAllInventory();
      household.inventory = (rawInv || []).map((item) => ({
        ...item,
        id: String(item.id),
        name: item.name || item.title || 'Pantry Item',
        title: item.title || item.name || 'Pantry Item',
        category: item.category || 'Pantry Staples',
        quantity: Number(item.quantity ?? item.size_number ?? 1),
        unit: item.unit || item.size_unit || 'items',
        location: item.location || 'Main Pantry',
        expiresDate: item.expiration_date || undefined,
        minThreshold: Number(item.min_threshold || 1),
        notes: item.notes || undefined,
        barcode: item.barcode || undefined,
        lastUpdated: item.updated_at ? String(item.updated_at).split('T')[0] : todayStr,
      }));
    } catch (e) {
      console.warn('Unified state inventory warning:', e.message);
    }

    try {
      const rawLeftovers = await getAllLeftovers();
      household.leftovers = (rawLeftovers || []).map((l) => ({
        ...l,
        id: String(l.id),
        name: l.name,
        portions: Number(l.servings || l.portions || 1),
        expiresDate: l.expiration_date ? String(l.expiration_date).split('T')[0] : todayStr,
        dateLogged: l.date_added ? String(l.date_added).split('T')[0] : todayStr,
        storageLocation: l.location || 'Fridge Top Shelf',
        notes: l.notes || undefined,
      }));
    } catch (e) {
      console.warn('Unified state leftovers warning:', e.message);
    }

    // 6. Finance (Bills, Subscriptions)
    const finance = {
      bills: [],
      subscriptions: [],
    };
    try {
      const rawBills = await db.all('SELECT * FROM recurring_bills ORDER BY next_billing_date ASC');
      finance.bills = (rawBills || []).map((b) => ({
        ...b,
        id: String(b.id),
        name: b.name || 'Bill',
        amount: parseFloat(b.amount) || 0,
        dueDate: b.next_billing_date || todayStr,
        isPaid: Boolean(b.is_paid || b.active === 0),
        category: b.tag || 'Utilities',
        tag: b.tag || undefined,
        billingCycle: b.billing_cycle || 'monthly',
        active: b.active !== undefined ? Boolean(b.active) : true,
        paymentMethod: b.payment_method || undefined,
      }));
    } catch (e) {
      console.warn('Unified state bills warning:', e.message);
    }

    try {
      const rawSubs = await db.all('SELECT * FROM subscriptions ORDER BY next_billing_date ASC');
      finance.subscriptions = (rawSubs || []).map((s) => ({
        ...s,
        id: String(s.id),
        name: s.name || 'Subscription',
        cost: parseFloat(s.amount ?? s.cost) || 0,
        billingCycle: s.billing_cycle || 'monthly',
        nextBillingDate: s.next_billing_date || todayStr,
        category: s.category || 'Entertainment',
        autoRenew: true,
        active: s.active !== undefined ? Boolean(s.active) : true,
        paymentMethod: s.payment_method || undefined,
        notes: s.notes || undefined,
      }));
    } catch (e) {
      console.warn('Unified state subscriptions warning:', e.message);
    }

    // 7. Library & Games
    const library = { books: [] };
    const entertainment = { games: [] };
    try {
      const rawBooks = await getAllBooks({});
      library.books = (rawBooks || []).map((b) => ({
        ...b,
        id: String(b.id),
      }));
    } catch (_) {}

    try {
      const rawGames = await db.all('SELECT * FROM board_games ORDER BY title ASC');
      entertainment.games = (rawGames || []).map((g) => ({
        ...g,
        id: String(g.id),
      }));
    } catch (_) {}

    res.json({
      success: true,
      revision: unifiedStateRevision,
      lastMutation: lastUnifiedMutation,
      serverTime: new Date().toISOString(),
      members,
      locations,
      people,
      plans,
      household,
      finance,
      library,
      entertainment,
    });
  } catch (error) {
    console.error('Error building unified state:', error);
    res.status(500).json({ error: error.message });
  }
});

// Set up storage folders
const DATA_DIR = process.env.DATA_DIR || './data';
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const TEMPLATES_DIR = path.join(DATA_DIR, 'templates');

if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(TEMPLATES_DIR)) fs.mkdirSync(TEMPLATES_DIR, { recursive: true });

// Expose uploaded files static directories
app.use('/uploads', express.static(UPLOADS_DIR));

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (file.fieldname === 'template') {
      cb(null, TEMPLATES_DIR);
    } else {
      cb(null, UPLOADS_DIR);
    }
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    cb(null, file.fieldname + '-' + uniqueSuffix + ext);
  }
});

const upload = multer({ storage });

// Initialize database
async function bootstrap() {
  await getDb();
  console.log('Database initialized.');
}
bootstrap();

// GET /api/version - Public application version and tech stack info
app.get('/api/version', (req, res) => {
  let commit = process.env.GIT_COMMIT || process.env.GITHUB_SHA || '';
  if (!commit) {
    try {
      commit = execSync('git rev-parse HEAD', { timeout: 1000 }).toString().trim();
    } catch (e) {
      commit = 'main';
    }
  }

  res.json({
    name: 'Family Hub',
    version: '1.0.0',
    commit: commit,
    build: process.env.BUILD_NUMBER || process.env.GITHUB_RUN_NUMBER || 'prod',
    repository: 'https://github.com/jwagner77/family_app',
    node_version: process.version,
    platform: process.platform,
    arch: process.arch,
    uptime_seconds: Math.floor(process.uptime()),
    components: {
      frontend: {
        framework: 'React 18',
        react_version: '^18.3.1',
        bundler: 'Vite',
        vite_version: '^5.2.11',
        icons: 'Lucide React ^0.378.0',
        scanner: 'html5-qrcode ^2.3.8'
      },
      backend: {
        runtime: `Node.js ${process.version}`,
        framework: 'Express ^4.19.2',
        database_driver: 'sqlite3 ^5.1.7 / sqlite ^5.1.1',
        export_engine: 'docxtemplater ^3.45.0 & pizzip ^3.1.4',
        ocr_engine: 'tesseract.js ^5.0.5',
        mailer: 'nodemailer ^6.9.13',
        uploader: 'multer ^1.4.5-lts.1',
        csv_engine: 'csv-parser ^3.0.0'
      },
      database: {
        engine: 'SQLite 3 (WAL Mode)',
        storage: 'Persistent Volume Mount (/data/base.db)'
      },
      infrastructure: {
        container: 'Docker Multi-stage Container',
        orchestration: 'Portainer CE / Docker Compose',
        ci_cd: 'GitHub Actions (GHCR)'
      }
    }
  });
});

// GET /api/health - Lightweight connectivity health check for mobile & companion apps
app.get('/api/health', async (req, res) => {
  try {
    const settings = await getSettings();
    res.json({
      status: 'ok',
      appName: settings.app_name || 'Family App',
      app_name: settings.app_name || 'Family App',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  }
});

// GET /api/app-info - Server capabilities & SSO discovery for Family_App_Android & companion clients
app.get('/api/app-info', async (req, res) => {
  try {
    const settings = await getSettings();
    const appName = settings.app_name || 'Family App';
    res.json({
      appName,
      app_name: appName,
      branding_icon: settings.branding_icon || '⚙️',
      branding_logo: settings.branding_logo || '',
      version: '1.0.0',
      sso: {
        google_sso_enabled: settings.google_sso_enabled === 'true',
        google_client_id: settings.google_client_id || '',
        oidc_enabled: settings.oidc_enabled === 'true',
        oidc_client_id: settings.oidc_client_id || '',
        oidc_tenant_id: settings.oidc_tenant_id || '',
        supports_pkce: true,
        supports_code_exchange: true,
        supports_device_session: true,
        init_endpoint: '/api/auth/sso/init',
        exchange_endpoint: '/api/auth/sso/exchange',
        poll_endpoint: '/api/auth/sso/poll',
        default_app_redirect_uri: 'familycompanion://auth/callback',
        allowed_schemes: ['familycompanion', 'com.jwagner.familycompanion', 'familyapp', 'capacitor', 'https', 'http']
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function formatAuthenticatedUser(user) {
  if (!user) return null;
  let permissions = {};
  if (user.role_permissions) {
    try {
      permissions = typeof user.role_permissions === 'string'
        ? JSON.parse(user.role_permissions)
        : user.role_permissions;
    } catch (e) {}
  }
  return {
    id: user.id,
    username: user.username,
    display_name: user.display_name || user.username,
    role_name: user.role_name,
    role: user.role_name,
    primary_color: user.primary_color || '#2c3e50',
    theme: user.theme || 'system',
    auth_provider: user.auth_provider || 'local',
    calendar_guid: user.calendar_guid || '',
    calendar_sync_mappings: user.calendar_sync_mappings
      ? (typeof user.calendar_sync_mappings === 'string' ? JSON.parse(user.calendar_sync_mappings) : user.calendar_sync_mappings)
      : {},
    timezone: user.timezone || 'US/New_York',
    birthday: user.birthday || '',
    phone: user.phone || '',
    email: user.email || '',
    picture_url: user.picture_url || '',
    avatar: user.picture_url || '',
    navbar_bg: user.navbar_bg || '',
    navbar_opacity: user.navbar_opacity !== null && user.navbar_opacity !== undefined ? user.navbar_opacity : 0.75,
    app_bg: user.app_bg || '',
    theme_info_cards: user.theme_info_cards || 0,
    text_color: user.text_color || 'white',
    dynamic_text_color: user.dynamic_text_color || 0,
    permissions
  };
}

// --- AUTHENTICATION ENDPOINTS ---


// POST /api/auth/passthrough - SSO passthrough login from One_App
app.post('/api/auth/passthrough', async (req, res) => {
  try {
    const apiKeyHeader = req.headers['x-api-key'] || req.headers['authorization']?.split(' ')[1];
    const apiKeyQuery = req.query.api_key;
    const apiKey = apiKeyHeader || apiKeyQuery;

    const settings = await getSettings();
    if (!settings.api_key || settings.api_key !== apiKey) {
      return res.status(401).json({ error: 'Unauthorized: Invalid or missing API key' });
    }

    const { username, display_name, role_name, picture_url, picture, avatar } = req.body;
    const incomingPicture = picture_url || picture || avatar || null;
    if (!username) {
      return res.status(400).json({ error: 'Missing username in request body' });
    }

    let user = await getUserByUsername(username);
    if (!user) {
      // Find role
      const roles = await getAllRoles();
      const targetRoleName = role_name || 'Viewer';
      let role = roles.find(r => r.name.toLowerCase() === targetRoleName.toLowerCase()) || roles[0];
      if (!role) {
        return res.status(500).json({ error: 'No roles found in system to associate user.' });
      }
      
      const randomPassword = crypto.randomBytes(16).toString('hex');
      const newUserId = await createUser(username, randomPassword, role.id, display_name || username, 'sso');
      if (incomingPicture) {
        const db = await getDb();
        await db.run('UPDATE users SET picture_url = ? WHERE id = ?', [incomingPicture, newUserId]);
      }
      user = await getUserById(newUserId);
    } else {
      // Update display name and/or SSO picture if changed
      const updates = [];
      const vals = [];
      if (display_name && user.display_name !== display_name) {
        updates.push('display_name = ?');
        vals.push(display_name);
      }
      if (incomingPicture && (!user.picture_url || user.picture_url.startsWith('http') || user.picture_url.startsWith('/uploads/sso-avatar-'))) {
        updates.push('picture_url = ?');
        vals.push(incomingPicture);
      }
      if (updates.length > 0) {
        const db = await getDb();
        vals.push(user.id);
        await db.run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, vals);
        user = await getUserById(user.id);
      }
    }

    const token = generateToken({ id: user.id, username: user.username });
    res.json({ token, user: formatAuthenticatedUser(user) });
  } catch (error) {
    console.error('Passthrough login failed:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  try {
    const user = await getUserByUsername(username);
    if (!user || user.auth_provider !== 'local') {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const valid = verifyPassword(password, user.password);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const token = generateToken({ id: user.id, username: user.username });
    
    // Format response
    let permissions = {};
    if (user.role_permissions) {
      try {
        permissions = JSON.parse(user.role_permissions);
      } catch (e) {}
    }

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        display_name: user.display_name || user.username,
        role_name: user.role_name,
        primary_color: user.primary_color || '#2c3e50',
        theme: user.theme || 'system',
        auth_provider: user.auth_provider || 'local',
        calendar_guid: user.calendar_guid || '',
        calendar_sync_mappings: user.calendar_sync_mappings ? JSON.parse(user.calendar_sync_mappings) : {},
        timezone: user.timezone || 'US/New_York',
        birthday: user.birthday || '',
        phone: user.phone || '',
        email: user.email || '',
        picture_url: user.picture_url || '',
        navbar_bg: user.navbar_bg || '',
        navbar_opacity: user.navbar_opacity !== null && user.navbar_opacity !== undefined ? user.navbar_opacity : 0.75,
        app_bg: user.app_bg || '',
        theme_info_cards: user.theme_info_cards || 0,
        text_color: user.text_color || 'white',
        dynamic_text_color: user.dynamic_text_color || 0,
        permissions
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/auth/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

// --- USER MANAGEMENT ENDPOINTS ---

async function syncUserAsContact(user) {
  const db = await getDb();
  const isHidden = user.hide_from_contacts === 1 || user.hide_from_contacts === '1' || user.hide_from_contacts === true;
  if (isHidden) {
    await db.run('DELETE FROM contacts WHERE user_id = ?', [user.id]);
    return;
  }
  const contact = await db.get('SELECT id FROM contacts WHERE user_id = ?', [user.id]);
  if (!contact) {
    await db.run(
      'INSERT INTO contacts (name, email, phone, birthday, user_id, relationship) VALUES (?, ?, ?, ?, ?, ?)',
      [user.display_name || user.username, user.email || user.username, user.phone || null, user.birthday || null, user.id, 'Family']
    );
  } else {
    await db.run(
      'UPDATE contacts SET name = ?, email = ?, phone = ?, birthday = ? WHERE user_id = ?',
      [user.display_name || user.username, user.email || user.username, user.phone || null, user.birthday || null, user.id]
    );
  }
}

app.post('/api/users/profile', authenticate, async (req, res) => {
  try {
    const { primary_color, theme, display_name, timezone, calendar_guid, calendar_sync_mappings, birthday, phone, email, picture_url, navbar_bg, navbar_opacity, app_bg, theme_info_cards, text_color, dynamic_text_color } = req.body;
    const db = await getDb();
    
    const updates = [];
    const values = [];
    
    if (primary_color !== undefined) {
      updates.push('primary_color = ?');
      values.push(primary_color);
    }
    if (theme !== undefined) {
      updates.push('theme = ?');
      values.push(theme);
    }
    if (display_name !== undefined) {
      updates.push('display_name = ?');
      values.push(display_name);
    }
    if (timezone !== undefined) {
      updates.push('timezone = ?');
      values.push(timezone);
    }
    if (calendar_guid !== undefined) {
      updates.push('calendar_guid = ?');
      values.push(calendar_guid === '' ? null : calendar_guid);
    }
    if (calendar_sync_mappings !== undefined) {
      updates.push('calendar_sync_mappings = ?');
      values.push(typeof calendar_sync_mappings === 'string' ? calendar_sync_mappings : JSON.stringify(calendar_sync_mappings));
    }
    if (birthday !== undefined) {
      updates.push('birthday = ?');
      values.push(birthday === '' ? null : birthday);
    }
    if (phone !== undefined) {
      updates.push('phone = ?');
      values.push(phone === '' ? null : phone);
    }
    if (email !== undefined) {
      updates.push('email = ?');
      values.push(email === '' ? null : email);
    }
    if (picture_url !== undefined) {
      updates.push('picture_url = ?');
      values.push(picture_url === '' ? null : picture_url);
    }
    if (navbar_bg !== undefined) {
      updates.push('navbar_bg = ?');
      values.push(navbar_bg === '' ? null : navbar_bg);
    }
    if (navbar_opacity !== undefined) {
      updates.push('navbar_opacity = ?');
      values.push(navbar_opacity === '' ? null : navbar_opacity);
    }
    if (app_bg !== undefined) {
      updates.push('app_bg = ?');
      values.push(app_bg === '' ? null : app_bg);
    }
    if (theme_info_cards !== undefined) {
      updates.push('theme_info_cards = ?');
      values.push(theme_info_cards ? 1 : 0);
    }
    if (text_color !== undefined) {
      updates.push('text_color = ?');
      values.push(text_color);
    }
    if (dynamic_text_color !== undefined) {
      updates.push('dynamic_text_color = ?');
      values.push(dynamic_text_color ? 1 : 0);
    }
    
    if (updates.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }
    
    values.push(req.user.id);
    
    await db.run(
      `UPDATE users SET ${updates.join(', ')} WHERE id = ?`,
      values
    );

    // Fetch updated user details
    const updatedUserRaw = await getUserById(req.user.id);
    
    // Parse role permissions
    let permissions = {};
    if (updatedUserRaw.role_permissions) {
      try {
        permissions = JSON.parse(updatedUserRaw.role_permissions);
      } catch (e) {
        console.error('Failed to parse role permissions:', e);
      }
    }
    
    const updatedUser = {
      id: updatedUserRaw.id,
      username: updatedUserRaw.username,
      display_name: updatedUserRaw.display_name || updatedUserRaw.username,
      role_name: updatedUserRaw.role_name,
      primary_color: updatedUserRaw.primary_color || '#2c3e50',
      theme: updatedUserRaw.theme || 'system',
      auth_provider: updatedUserRaw.auth_provider || 'local',
      calendar_guid: updatedUserRaw.calendar_guid || '',
      calendar_sync_mappings: updatedUserRaw.calendar_sync_mappings ? JSON.parse(updatedUserRaw.calendar_sync_mappings) : {},
      timezone: updatedUserRaw.timezone || 'US/New_York',
      birthday: updatedUserRaw.birthday || '',
      phone: updatedUserRaw.phone || '',
      email: updatedUserRaw.email || '',
      picture_url: updatedUserRaw.picture_url || '',
      navbar_bg: updatedUserRaw.navbar_bg || '',
      navbar_opacity: updatedUserRaw.navbar_opacity !== null && updatedUserRaw.navbar_opacity !== undefined ? updatedUserRaw.navbar_opacity : 0.75,
      app_bg: updatedUserRaw.app_bg || '',
      theme_info_cards: updatedUserRaw.theme_info_cards || 0,
      text_color: updatedUserRaw.text_color || 'white',
      dynamic_text_color: updatedUserRaw.dynamic_text_color || 0,
      permissions
    };

    // Auto sync user as contact
    await syncUserAsContact(updatedUser);
    
    res.json({ message: 'Profile updated successfully', user: updatedUser });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users/profile/wallpaper', authenticate, upload.single('wallpaper'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No wallpaper file provided' });
    }
    const wallpaperUrl = `/uploads/${req.file.filename}`;
    const db = await getDb();
    await db.run('UPDATE users SET app_bg = ? WHERE id = ?', [wallpaperUrl, req.user.id]);
    const updatedUser = await getUserById(req.user.id);
    res.json({ url: wallpaperUrl, user: updatedUser });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users/profile/navbar-bg', authenticate, upload.single('navbar_bg'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No navbar background file provided' });
    }
    const navbarBgUrl = `/uploads/${req.file.filename}`;
    const db = await getDb();
    await db.run('UPDATE users SET navbar_bg = ? WHERE id = ?', [navbarBgUrl, req.user.id]);
    const updatedUser = await getUserById(req.user.id);
    res.json({ url: navbarBgUrl, user: updatedUser });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- USER IMPORTANT DATES ENDPOINTS ---
app.get('/api/users/profile/important-dates', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const dates = await db.all('SELECT * FROM user_important_dates WHERE user_id = ?', [req.user.id]);
    res.json(dates);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users/important-dates', authenticate, async (req, res) => {
  try {
    const { name, date, shared_with_type, shared_with_user_id, shared_with_contact_id } = req.body;
    if (!name || !date) {
      return res.status(400).json({ error: 'Name and Date are required' });
    }
    const db = await getDb();
    const result = await db.run(
      'INSERT INTO user_important_dates (user_id, name, date, shared_with_type, shared_with_user_id, shared_with_contact_id) VALUES (?, ?, ?, ?, ?, ?)',
      [req.user.id, name, date, shared_with_type || 'none', shared_with_user_id || null, shared_with_contact_id || null]
    );
    const newDate = await db.get('SELECT * FROM user_important_dates WHERE id = ?', [result.lastID]);
    res.status(201).json(newDate);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/users/important-dates/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, date, shared_with_type, shared_with_user_id, shared_with_contact_id } = req.body;
    if (!name || !date) {
      return res.status(400).json({ error: 'Name and Date are required' });
    }
    const db = await getDb();
    const existing = await db.get('SELECT * FROM user_important_dates WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Date entry not found' });
    }
    await db.run(
      'UPDATE user_important_dates SET name = ?, date = ?, shared_with_type = ?, shared_with_user_id = ?, shared_with_contact_id = ? WHERE id = ?',
      [name, date, shared_with_type || 'none', shared_with_user_id || null, shared_with_contact_id || null, id]
    );
    const updatedDate = await db.get('SELECT * FROM user_important_dates WHERE id = ?', [id]);
    res.json(updatedDate);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/users/important-dates/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const db = await getDb();
    const existing = await db.get('SELECT * FROM user_important_dates WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Date entry not found' });
    }
    await db.run('DELETE FROM user_important_dates WHERE id = ?', [id]);
    res.json({ message: 'Date entry deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- MOBILE PUSH TOKENS ENDPOINTS ---
app.get('/api/users/push-tokens', authenticate, async (req, res) => {
  try {
    const tokens = await getUserPushTokens(req.user.id);
    res.json(tokens);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users/push-token', authenticate, async (req, res) => {
  try {
    const { token, platform, device_name } = req.body;
    if (!token) {
      return res.status(400).json({ error: 'Push token is required' });
    }
    await saveUserPushToken(req.user.id, token, platform || 'mobile', device_name || '');
    res.status(201).json({ message: 'Push token registered successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/users/push-token', authenticate, async (req, res) => {
  try {
    const token = req.body.token || req.query.token;
    await deleteUserPushToken(req.user.id, token || null);
    res.json({ message: 'Push token unregistered successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- RELATIONSHIPS ENDPOINTS ---
app.get('/api/relationships', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const rels = await db.all('SELECT * FROM relationships');
    res.json(rels);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/relationships', authenticate, async (req, res) => {
  try {
    const { from_person_type, from_person_id, to_person_type, to_person_id, relationship_type, reciprocal_type } = req.body;
    if (!from_person_type || !from_person_id || !to_person_type || !to_person_id || !relationship_type) {
      return res.status(400).json({ error: 'All relationship fields are required' });
    }
    const db = await getDb();
    
    // Insert primary relationship
    await db.run(
      'INSERT OR REPLACE INTO relationships (from_person_type, from_person_id, to_person_type, to_person_id, relationship_type) VALUES (?, ?, ?, ?, ?)',
      [from_person_type, from_person_id, to_person_type, to_person_id, relationship_type.trim()]
    );

    // If reciprocal_type is provided, insert or update the reverse relationship
    if (reciprocal_type && reciprocal_type.trim()) {
      await db.run(
        'INSERT OR REPLACE INTO relationships (from_person_type, from_person_id, to_person_type, to_person_id, relationship_type) VALUES (?, ?, ?, ?, ?)',
        [to_person_type, to_person_id, from_person_type, from_person_id, reciprocal_type.trim()]
      );
    }

    const savedRel = await db.get(
      'SELECT * FROM relationships WHERE from_person_type = ? AND from_person_id = ? AND to_person_type = ? AND to_person_id = ?',
      [from_person_type, from_person_id, to_person_type, to_person_id]
    );
    res.status(201).json(savedRel);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/relationships/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const db = await getDb();
    const rel = await db.get('SELECT * FROM relationships WHERE id = ?', [id]);
    if (rel) {
      // Also delete reciprocal relationship if present
      await db.run(
        'DELETE FROM relationships WHERE from_person_type = ? AND from_person_id = ? AND to_person_type = ? AND to_person_id = ?',
        [rel.to_person_type, rel.to_person_id, rel.from_person_type, rel.from_person_id]
      );
      await db.run('DELETE FROM relationships WHERE id = ?', [id]);
    }
    res.json({ message: 'Relationship deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users/reset-password', authenticate, async (req, res) => {
  try {
    const { userId, newPassword } = req.body;
    if (!newPassword || !newPassword.trim()) {
      return res.status(400).json({ error: 'New password cannot be empty' });
    }

    const user = await getUserById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (req.user.role_name !== 'Administrator' && req.user.id !== user.id) {
      return res.status(403).json({ error: 'Permission denied. Cannot reset other user\'s password.' });
    }

    const db = await getDb();
    const hashed = crypto.randomBytes(16).toString('hex');
    const hash = crypto.pbkdf2Sync(newPassword, hashed, 1000, 64, 'sha512').toString('hex');
    const newHashedPassword = `${hashed}:${hash}`;

    await db.run("UPDATE users SET password = ? WHERE id = ?", [newHashedPassword, userId]);
    
    res.json({ message: 'Password reset successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- FAMILY TRACKER / USER LOCATIONS ENDPOINTS ---

const handleGetFamilyLocations = async (req, res) => {
  try {
    const rawUsers = await getLatestUserLocations();
    const users = enrichLocationsWithCompanionPresence(rawUsers);
    const locations = users.filter((u) => u.has_location);
    const activeCompanionCount = users.filter((u) => u.is_app_connected).length;
    res.json({
      success: true,
      companion_connected: activeCompanionCount > 0 || locations.length > 0,
      active_companion_count: activeCompanionCount,
      located_count: locations.length,
      server_time: new Date().toISOString(),
      users,
      locations,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

app.get('/api/locations', authenticate, handleGetFamilyLocations);
app.get('/api/family-track/locations', authenticate, handleGetFamilyLocations);
app.get('/api/people/locations', authenticate, handleGetFamilyLocations);
app.get('/api/users/locations', authenticate, handleGetFamilyLocations);

const handlePostFamilyLocations = async (req, res) => {
  try {
    const body = req.body || {};
    recordCompanionPresence(req.user, req, {
      forceCompanion: true,
      trackingEnabled: body.trackingEnabled ?? body.tracking_enabled ?? true,
      permissionStatus: body.permissionStatus || body.permission_status || 'granted',
      platform: body.platform || 'android',
    });

    let points = [];
    if (Array.isArray(body)) {
      points = body;
    } else if (body && Array.isArray(body.locations)) {
      points = body.locations;
    } else if (body && Array.isArray(body.points)) {
      points = body.points;
    } else if (
      body &&
      typeof body === 'object' &&
      (body.latitude !== undefined || body.lat !== undefined)
    ) {
      points = [body];
    }

    if (points.length === 0) {
      // Heartbeat-only check-in (e.g., Android app connected while waiting for GPS lock)
      return res.status(200).json({
        success: true,
        heartbeat: true,
        syncedCount: 0,
        serverTime: new Date().toISOString(),
      });
    }

    const { syncedCount, latestPoint } = await saveUserLocationPoints(req.user?.id, points);
    res.status(201).json({
      success: true,
      syncedCount,
      latestLocation: latestPoint,
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

app.post('/api/locations', authenticate, handlePostFamilyLocations);
app.post('/api/locations/heartbeat', authenticate, handlePostFamilyLocations);
app.post('/api/family-track/locations', authenticate, handlePostFamilyLocations);
app.post('/api/people/locations', authenticate, handlePostFamilyLocations);
app.post('/api/users/location', authenticate, handlePostFamilyLocations);

app.get('/api/locations/:userId/history', authenticate, async (req, res) => {
  try {
    const history = await getUserLocationHistory(req.params.userId, req.query.limit || 50);
    res.json({ success: true, history });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/locations/:userId', authenticate, async (req, res) => {
  try {
    const targetId = Number(req.params.userId);
    if (req.user.id !== targetId && req.user.role_name !== 'Administrator' && req.user.id !== 1) {
      return res.status(403).json({ error: 'Permission denied' });
    }
    await deleteUserLocations(targetId);
    res.json({ success: true, message: 'Location history cleared' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/users', authenticate, async (req, res) => {
  try {
    const users = await getAllUsers();
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users', authenticate, requirePermission('users', 'full'), async (req, res) => {
  try {
    const { username, password, role_id, display_name, hide_from_contacts } = req.body;
    if (!username || !password || !role_id) {
      return res.status(400).json({ error: 'Username, password, and role are required' });
    }
    const hideVal = (hide_from_contacts === 1 || hide_from_contacts === '1' || hide_from_contacts === true) ? 1 : 0;
    const id = await createUser(username.trim(), password, role_id, display_name ? display_name.trim() : null, 'local', hideVal);
    const newUser = await getUserById(id);
    if (newUser) {
      await syncUserAsContact(newUser);
    }
    sendNotification('User Created', `A new user account was created: "${username}".`, 'User Managed');
    res.status(201).json({ id, message: 'User created successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/users/:id', authenticate, requirePermission('users', 'full'), async (req, res) => {
  try {
    const { username, password, role_id, display_name, hide_from_contacts } = req.body;
    await updateUser(req.params.id, username, password, role_id, display_name, hide_from_contacts);
    const updatedUser = await getUserById(req.params.id);
    if (updatedUser) {
      await syncUserAsContact(updatedUser);
    }
    res.json({ message: 'User updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/users/:id', authenticate, requirePermission('users', 'full'), async (req, res) => {
  try {
    await deleteUser(req.params.id);
    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- ROLE MANAGEMENT ENDPOINTS ---

app.get('/api/roles', authenticate, requirePermission('roles', 'read'), async (req, res) => {
  try {
    const roles = await getAllRoles();
    res.json(roles);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/roles', authenticate, requirePermission('roles', 'full'), async (req, res) => {
  try {
    const { name, permissions } = req.body;
    if (!name || !permissions) {
      return res.status(400).json({ error: 'Role name and permissions are required' });
    }
    const id = await createRole(name, permissions);
    res.status(201).json({ id, message: 'Role created successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/roles/:id', authenticate, requirePermission('roles', 'full'), async (req, res) => {
  try {
    const { name, permissions } = req.body;
    await updateRole(req.params.id, name, permissions);
    res.json({ message: 'Role updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/roles/:id', authenticate, requirePermission('roles', 'full'), async (req, res) => {
  try {
    await deleteRole(req.params.id);
    res.json({ message: 'Role deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- SETTINGS & VERSION ENDPOINTS ---

app.get('/api/version', async (req, res) => {
  try {
    let gitCommit = process.env.GIT_COMMIT || '';
    let appVersion = process.env.APP_VERSION || '';
    let buildNumber = process.env.BUILD_NUMBER || '';

    // If version not set in env, inspect package.json
    if (!appVersion) {
      try {
        const pkgPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'package.json');
        if (fs.existsSync(pkgPath)) {
          const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
          appVersion = pkg.version || '1.0.0';
        }
      } catch (e) {
        appVersion = '1.0.0';
      }
    }

    // If git commit not set in env, attempt git command fallback
    if (!gitCommit) {
      try {
        gitCommit = execSync('git rev-parse --short HEAD', { timeout: 1000 }).toString().trim();
      } catch (e) {
        gitCommit = '';
      }
    }

    res.json({
      version: appVersion || '1.0.0',
      commit: gitCommit,
      build: buildNumber,
      repository: 'https://github.com/jwagner77/family_app',
      node_version: process.version
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/settings/public', async (req, res) => {
  try {
    const settings = await getSettings();
    res.json({
      app_name: settings.app_name || 'Base App',
      branding_icon: settings.branding_icon || '⚙️',
      branding_logo: settings.branding_logo || '',
      branding_logo_light: settings.branding_logo_light || '',
      branding_logo_dark: settings.branding_logo_dark || '',
      branding_favicon: settings.branding_favicon || '',
      dashboard_refresh_interval: settings.dashboard_refresh_interval || 'disabled',
      dashboard_bg_type: settings.dashboard_bg_type || 'theme',
      dashboard_bg_value: settings.dashboard_bg_value || '',
      dashboard_bg_unsplash_keywords: settings.dashboard_bg_unsplash_keywords || '',
      dashboard_card_opacity: settings.dashboard_card_opacity !== undefined ? settings.dashboard_card_opacity : '75',
      dashboard_card_blur: settings.dashboard_card_blur !== undefined ? settings.dashboard_card_blur : '8',
      dashboard_rotation_enabled: settings.dashboard_rotation_enabled || 'false',
      dashboard_rotation_interval: settings.dashboard_rotation_interval || '30',
      dashboard_rotation_dashboards: settings.dashboard_rotation_dashboards || '["default"]',
      calendar_event_color: settings.calendar_event_color || '#3b82f6',
      calendar_holiday_color: settings.calendar_holiday_color || '#f97316',
      calendar_task_color: settings.calendar_task_color || '#10b981',
      calendar_bill_color: settings.calendar_bill_color || '#ef4444',
      calendar_sub_color: settings.calendar_sub_color || '#8b5cf6',
      calendar_contact_event_color: settings.calendar_contact_event_color || '#ec4899',
      mtg_url: settings.mtg_url || ''
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/settings', authenticate, requirePermission('settings_general', 'read'), async (req, res) => {
  try {
    const settings = await getSettings();
    if (req.user.role_name !== 'Administrator') {
      delete settings.notify_smtp_pass;
      delete settings.oidc_client_secret;
      delete settings.google_client_secret;
      delete settings.notify_webhook_secret;
      delete settings.mtg_key;
      delete settings.library_key;
      delete settings.task_key;
      delete settings.unsplash_key;
      delete settings.unsplash_app_id;
      delete settings.unsplash_secret;
      delete settings.github_token;
      delete settings.isbndb_api_key;
      delete settings.google_books_api_key;
      delete settings.monarch_token;
    }
    res.json(settings);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settings', authenticate, requirePermission('settings_general', 'full'), async (req, res) => {
  try {
    const rawSettings = req.body;
    const settings = { ...rawSettings };
    
    if (settings.notify_smtp_pass === '••••••••' || settings.notify_smtp_pass === '') {
      delete settings.notify_smtp_pass;
    }
    if (settings.oidc_client_secret === '••••••••' || settings.oidc_client_secret === '') {
      delete settings.oidc_client_secret;
      delete settings.google_client_secret;
    }
    if (settings.google_client_secret === '••••••••' || settings.google_client_secret === '') {
      delete settings.google_client_secret;
    }
    if (settings.notify_webhook_secret === '••••••••' || settings.notify_webhook_secret === '') {
      delete settings.notify_webhook_secret;
    }
    if (settings.mtg_key === '••••••••' || settings.mtg_key === '') {
      delete settings.mtg_key;
    }
    if (settings.library_key === '••••••••' || settings.library_key === '') {
      delete settings.library_key;
    }
    if (settings.task_key === '••••••••' || settings.task_key === '') {
      delete settings.task_key;
    }
    if (settings.unsplash_key === '••••••••' || settings.unsplash_key === '') {
      delete settings.unsplash_key;
    }
    if (settings.unsplash_app_id === '••••••••' || settings.unsplash_app_id === '') {
      delete settings.unsplash_app_id;
    }
    if (settings.unsplash_secret === '••••••••' || settings.unsplash_secret === '') {
      delete settings.unsplash_secret;
    }
    if (settings.github_token === '••••••••' || settings.github_token === '') {
      delete settings.github_token;
    }
    if (settings.isbndb_api_key === '••••••••' || settings.isbndb_api_key === '') {
      delete settings.isbndb_api_key;
    }
    if (settings.google_books_api_key === '••••••••' || settings.google_books_api_key === '') {
      delete settings.google_books_api_key;
    }
    if (settings.monarch_token === '••••••••' || settings.monarch_token === '') {
      delete settings.monarch_token;
    }

    await saveSettings(settings);
    res.json({ message: 'Settings saved successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settings/branding/logo/:type?', authenticate, requirePermission('settings_branding', 'full'), upload.single('logo'), async (req, res) => {
  try {
    const type = req.params.type || 'general';
    if (!['light', 'dark', 'general'].includes(type)) {
      return res.status(400).json({ error: 'Invalid logo type. Must be light or dark' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No logo file provided' });
    }
    
    const logoUrl = `/uploads/${req.file.filename}`;
    const settingKey = type === 'general' ? 'branding_logo' : `branding_logo_${type}`;
    await saveSettings({ [settingKey]: logoUrl });
    
    res.json({ 
      logoUrl, 
      branding_logo: settingKey === 'branding_logo' ? logoUrl : undefined,
      branding_logo_light: settingKey === 'branding_logo_light' ? logoUrl : undefined,
      branding_logo_dark: settingKey === 'branding_logo_dark' ? logoUrl : undefined,
      message: 'Logo uploaded successfully' 
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/settings/branding/logo/:type?', authenticate, requirePermission('settings_branding', 'full'), async (req, res) => {
  try {
    const type = req.params.type || 'general';
    if (!['light', 'dark', 'general'].includes(type)) {
      return res.status(400).json({ error: 'Invalid logo type. Must be light or dark' });
    }
    const settings = await getSettings();
    const settingKey = type === 'general' ? 'branding_logo' : `branding_logo_${type}`;
    const logoPath = settings[settingKey];
    if (logoPath) {
      const fullPath = path.join(DATA_DIR, logoPath.replace(/^\//, ''));
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    }
    await saveSettings({ [settingKey]: '' });
    res.json({ message: 'Branding logo deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settings/branding/favicon', authenticate, requirePermission('settings_branding', 'full'), upload.single('favicon'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No favicon file provided' });
    }
    
    const faviconUrl = `/uploads/${req.file.filename}`;
    await saveSettings({ branding_favicon: faviconUrl });
    
    res.json({ faviconUrl, message: 'Favicon uploaded successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/settings/branding/favicon', authenticate, requirePermission('settings_branding', 'full'), async (req, res) => {
  try {
    const settings = await getSettings();
    if (settings.branding_favicon) {
      const fullPath = path.join(DATA_DIR, settings.branding_favicon.replace(/^\//, ''));
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    }
    await saveSettings({ branding_favicon: '' });
    res.json({ message: 'Favicon deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settings/dashboard/background', authenticate, requirePermission('settings_general', 'full'), upload.single('background'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No background file provided' });
    }
    
    const backgroundUrl = `/uploads/${req.file.filename}`;
    await saveSettings({ dashboard_bg_value: backgroundUrl, dashboard_bg_type: 'upload' });
    
    res.json({ backgroundUrl, message: 'Background uploaded successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/settings/dashboard/background', authenticate, requirePermission('settings_general', 'full'), async (req, res) => {
  try {
    const settings = await getSettings();
    if (settings.dashboard_bg_value && settings.dashboard_bg_value.startsWith('/uploads/')) {
      const fullPath = path.join(DATA_DIR, settings.dashboard_bg_value.replace(/^\//, ''));
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    }
    await saveSettings({ dashboard_bg_value: '', dashboard_bg_type: 'theme' });
    res.json({ message: 'Background deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/settings/api-key', authenticate, requirePermission('settings_general', 'read'), async (req, res) => {
  try {
    const settings = await getSettings();
    res.json({ api_key: settings.api_key || '' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settings/api-key', authenticate, requirePermission('settings_general', 'full'), async (req, res) => {
  try {
    const newKey = crypto.randomBytes(32).toString('hex');
    await saveSettings({ api_key: newKey });
    res.json({ api_key: newKey, message: 'API key generated/rotated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/settings/share-token', authenticate, requirePermission('settings_general', 'read'), async (req, res) => {
  try {
    const settings = await getSettings();
    res.json({ share_token: settings.dashboard_share_token || '' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settings/share-token', authenticate, requirePermission('settings_general', 'full'), async (req, res) => {
  try {
    const { custom_token } = req.body || {};
    let newToken = '';
    if (custom_token && typeof custom_token === 'string' && custom_token.trim()) {
      const sanitized = custom_token.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      if (sanitized.length >= 2) {
        newToken = sanitized;
      }
    }
    if (!newToken) {
      newToken = 'd-' + crypto.randomBytes(3).toString('hex');
    }
    await saveSettings({ dashboard_share_token: newToken });
    res.json({ share_token: newToken, message: 'Share token generated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/settings/share-token', authenticate, requirePermission('settings_general', 'full'), async (req, res) => {
  try {
    await saveSettings({ dashboard_share_token: '' });
    res.json({ message: 'Share token revoked successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- NOTIFICATIONS MANAGEMENT ENDPOINTS ---

app.post('/api/notifications/settings', authenticate, async (req, res) => {
  try {
    if (req.user.role_name !== 'Administrator') {
      return res.status(403).json({ error: 'Permission denied. Administrator access required.' });
    }
    const settings = req.body;
    if (settings.notify_smtp_pass === '••••••••') {
      delete settings.notify_smtp_pass;
    }
    await saveSettings(settings);
    res.json({ message: 'Notification settings updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/notifications/active', authenticate, async (req, res) => {
  try {
    if (req.user.role_name !== 'Administrator') {
      return res.status(403).json({ error: 'Permission denied' });
    }
    const db = await getDb();
    const logs = await db.all('SELECT * FROM notification_logs ORDER BY created_at DESC LIMIT 100');
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/notifications/unread', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const logs = await db.all('SELECT * FROM notification_logs WHERE is_read = 0 OR is_read IS NULL ORDER BY created_at DESC LIMIT 50');
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/notifications/:id/read', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    await db.run('UPDATE notification_logs SET is_read = 1 WHERE id = ?', req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/notifications/read-all', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    await db.run('UPDATE notification_logs SET is_read = 1 WHERE is_read = 0');
    res.json({ success: true, message: 'All notifications marked as read' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/notifications/clear', authenticate, async (req, res) => {
  try {
    if (req.user.role_name !== 'Administrator') {
      return res.status(403).json({ error: 'Permission denied' });
    }
    const db = await getDb();
    await db.run('DELETE FROM notification_logs');
    res.json({ message: 'Notification log cleared' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- GET NOTIFICATION SETTINGS ---
app.get('/api/notifications/settings', authenticate, async (req, res) => {
  if (req.user.role_name !== 'Administrator') {
    return res.status(403).json({ error: 'Permission denied: Administrator role required.' });
  }
  try {
    const settings = await getSettings();
    const keys = [
      'notify_smtp_host', 'notify_smtp_port', 'notify_smtp_secure', 'notify_smtp_user', 'notify_smtp_pass', 'notify_smtp_from', 'notify_smtp_to',
      'notify_discord_webhook_url',
      'notify_webhook_url', 'notify_webhook_secret',
      'notify_subscription_due_today', 'notify_bill_due_today',
      'notify_recipe_added', 'notify_recipe_deleted', 'notify_meal_plan_updated', 'notify_leftovers_added', 'notify_leftovers_expiring', 'notify_inventory_expiring',
      'notify_leftovers_expiry_days', 'notify_inventory_expiry_days',
      'notify_book_added', 'notify_book_deleted', 'notify_log_added', 'notify_book_started', 'notify_book_completed',
      'fr_notify_smtp_enabled', 'fr_notify_smtp_to', 'fr_notify_discord_enabled', 'fr_notify_discord_webhook_url', 'fr_notify_webhook_enabled', 'fr_notify_webhook_url',
      'bug_notify_smtp_enabled', 'bug_notify_smtp_to', 'bug_notify_discord_enabled', 'bug_notify_discord_webhook_url', 'bug_notify_webhook_enabled', 'bug_notify_webhook_url'
    ];
    const notifyConfig = {};
    keys.forEach(k => {
      notifyConfig[k] = settings[k] !== undefined ? settings[k] : '';
    });
    if (notifyConfig.notify_smtp_pass) {
      notifyConfig.notify_smtp_pass = '••••••••';
    }
    res.json(notifyConfig);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- NOTIFICATION UTILITIES FOR BUGS & FEATURES ---
async function sendFeatureOrBugNotification(type, title, body, item, originUrl) {
  try {
    const settings = await getSettings();
    const appName = settings.app_name || 'Home Hub';
    const prefix = type === 'feature' ? 'fr_' : 'bug_';
    
    // SMTP Email
    if (settings[`${prefix}notify_smtp_enabled`] === 'true') {
      const toEmail = settings[`${prefix}notify_smtp_to`] || settings.notify_smtp_to;
      if (settings.notify_smtp_host && toEmail) {
        try {
          const isSecure = settings.notify_smtp_secure === 'true';
          const transporter = nodemailer.createTransport({
            host: settings.notify_smtp_host,
            port: parseInt(settings.notify_smtp_port, 10) || 587,
            secure: isSecure,
            auth: settings.notify_smtp_user ? {
              user: settings.notify_smtp_user,
              pass: settings.notify_smtp_pass || ''
            } : undefined
          });

          await transporter.sendMail({
            from: settings.notify_smtp_from || settings.notify_smtp_user || 'no-reply@homehub.local',
            to: toEmail,
            subject: `[${appName}] ${title}`,
            text: `Origin App: ${appName}\nLink: ${originUrl || 'N/A'}\n\n${body}\n\nDetails:\n${JSON.stringify(item, null, 2)}`
          });
          console.log(`SMTP ${type} email notification sent to ${toEmail}.`);
        } catch (err) {
          console.error(`SMTP ${type} email error:`, err.message);
        }
      }
    }

    // Discord Webhook
    if (settings[`${prefix}notify_discord_enabled`] === 'true') {
      const webhookUrl = settings[`${prefix}notify_discord_webhook_url`];
      if (webhookUrl) {
        try {
          let fields = [];
          if (type === 'bug') {
            fields = [
              { name: 'Severity', value: (item.severity || 'Medium').toUpperCase(), inline: true },
              { name: 'Status', value: (item.status || 'Open').toUpperCase(), inline: true },
              { name: 'Steps to Reproduce', value: item.steps_to_reproduce || 'N/A' }
            ];
          } else {
            fields = [
              { name: 'Status', value: (item.status || 'Pending').toUpperCase(), inline: true }
            ];
          }

          const fieldsCopy = [
            { name: 'Origin', value: appName, inline: true },
            ...fields
          ];
          if (originUrl) {
            fieldsCopy.push({ name: 'View Page', value: `[Click Here to View](${originUrl})` });
          }

          const embed = {
            title: title,
            description: body,
            color: type === 'bug' ? 16711680 : 65280, // red for bugs, green for features
            fields: fieldsCopy,
            timestamp: new Date().toISOString()
          };

          await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              embeds: [embed]
            })
          });
          console.log(`Discord ${type} webhook notification sent.`);
        } catch (err) {
          console.error(`Discord ${type} error:`, err.message);
        }
      }
    }

    // General Webhook
    if (settings[`${prefix}notify_webhook_enabled`] === 'true') {
      const webhookUrl = settings[`${prefix}notify_webhook_url`];
      if (webhookUrl) {
        try {
          let callbackUrl = '';
          if (originUrl) {
            try {
              const urlObj = new URL(originUrl);
              callbackUrl = `${urlObj.origin}/api/webhooks/incoming-status?api_key=${settings.api_key || ''}`;
            } catch (e) {}
          }

          const payload = JSON.stringify({
            event_type: type === 'feature' ? 'feature_request' : 'bug_report',
            app_name: appName,
            url: originUrl,
            title,
            body,
            item,
            timestamp: new Date().toISOString(),
            callback_url: callbackUrl || null
          });

          const headers = { 'Content-Type': 'application/json' };
          
          if (settings.notify_webhook_secret) {
            const signature = crypto
              .createHmac('sha256', settings.notify_webhook_secret)
              .update(payload)
              .digest('hex');
            headers['X-Signature'] = signature;
          }

          await fetch(webhookUrl, {
            method: 'POST',
            headers,
            body: payload
          });
          console.log(`General ${type} webhook notification sent.`);
        } catch (err) {
          console.error(`Webhook ${type} error:`, err.message);
        }
      }
    }

    // GitHub Integration
    if (settings.github_integration_enabled === 'true') {
      const githubOwner = settings.github_owner;
      const githubRepo = settings.github_repo;
      const githubToken = settings.github_token;

      if (githubOwner && githubRepo && githubToken) {
        try {
          const label = type === 'feature' ? 'enhancement' : 'bug';
          const bodyMarkdown = `
### Description
${body}

---
*Reported via Family App portal.*
*Local Reference: [View details locally](${originUrl || '#'})*
          `;

          const response = await fetch(`https://api.github.com/repos/${githubOwner}/${githubRepo}/issues`, {
            method: 'POST',
            headers: {
              'Authorization': `token ${githubToken}`,
              'Accept': 'application/vnd.github.v3+json',
              'Content-Type': 'application/json',
              'User-Agent': 'Family-App-Server'
            },
            body: JSON.stringify({
              title: title,
              body: bodyMarkdown.trim(),
              labels: [label, 'portal']
            })
          });

          if (response.ok) {
            const githubData = await response.json();
            console.log(`GitHub issue created: ${githubData.html_url}`);
            
            // Save the Github Issue URL on our local record for easy reference
            const dbInstance = await getDb();
            const tableName = type === 'feature' ? 'feature_requests' : 'bug_reports';
            await dbInstance.run(
              `UPDATE ${tableName} SET github_issue_url = ?, github_issue_number = ? WHERE id = ?`,
              [githubData.html_url, githubData.number, item.id]
            );
          } else {
            console.error('GitHub API error:', await response.text());
          }
        } catch (err) {
          console.error('GitHub Sync error:', err.message);
        }
      }
    }

    // Insert into notification logs as well
    const db = await getDb();
    await db.run(
      'INSERT INTO notification_logs (title, body, event_type) VALUES (?, ?, ?)',
      [title, body, type === 'feature' ? 'feature_request' : 'bug_report']
    );
  } catch (error) {
    console.error('Notification dispatch failed:', error.message);
  }
}

// --- FEATURE REQUESTS ENDPOINTS ---
app.get('/api/features', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const features = await db.all(`
      SELECT f.*, u.username as creator_username, u.display_name as creator_display_name
      FROM feature_requests f
      LEFT JOIN users u ON f.user_id = u.id
      ORDER BY f.created_at DESC
    `);
    res.json(features);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/features', authenticate, upload.single('screenshot'), async (req, res) => {
  try {
    const { title, description } = req.body;
    if (!title || !title.trim() || !description || !description.trim()) {
      return res.status(400).json({ error: 'Title and description are required' });
    }

    const db = await getDb();
    const result = await db.run(
      'INSERT INTO feature_requests (title, description, screenshot_path, user_id) VALUES (?, ?, ?, ?)',
      [title.trim(), description.trim(), req.file ? `/uploads/${req.file.filename}` : null, req.user.id]
    );

    const newFeature = await db.get('SELECT * FROM feature_requests WHERE id = ?', [result.lastID]);
    
    // Construct base URL from referrer or host header
    const referer = req.headers.referer;
    let baseOrigin = '';
    if (referer) {
      try {
        const refUrl = new URL(referer);
        baseOrigin = refUrl.origin;
      } catch (e) {}
    }
    if (!baseOrigin) {
      baseOrigin = req.headers.origin || `${req.protocol}://${req.get('host')}`;
    }
    const linkUrl = `${baseOrigin}/#/features`;

    // Trigger notification
    const creatorName = req.user.display_name || req.user.username;
    await sendFeatureOrBugNotification(
      'feature',
      `New Feature Request: "${title.trim()}"`,
      `Submitted by ${creatorName}:\n\n${description.trim()}`,
      newFeature,
      linkUrl
    );

    res.status(201).json({ id: result.lastID, message: 'Feature request submitted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/features/:id', authenticate, async (req, res) => {
  try {
    if (req.user.role_name !== 'Administrator') {
      return res.status(403).json({ error: 'Permission denied. Administrator access required.' });
    }
    const { status } = req.body;
    const validStatuses = ['pending', 'under_review', 'planned', 'completed', 'rejected'];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Valid status is required' });
    }

    const db = await getDb();
    if (status === 'completed') {
      await db.run('UPDATE feature_requests SET status = ?, completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP) WHERE id = ?', [status, req.params.id]);
    } else {
      await db.run('UPDATE feature_requests SET status = ?, completed_at = NULL WHERE id = ?', [status, req.params.id]);
    }
    res.json({ message: 'Feature request updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/features/:id', authenticate, async (req, res) => {
  try {
    if (req.user.role_name !== 'Administrator') {
      return res.status(403).json({ error: 'Permission denied. Administrator access required.' });
    }
    const db = await getDb();
    const existingFeature = await db.get('SELECT screenshot_path FROM feature_requests WHERE id = ?', [req.params.id]);
    if (existingFeature && existingFeature.screenshot_path) {
      const fullPath = path.join(DATA_DIR, existingFeature.screenshot_path.replace(/^\//, ''));
      if (fs.existsSync(fullPath)) {
        try { fs.unlinkSync(fullPath); } catch (e) {}
      }
    }
    await db.run('DELETE FROM feature_requests WHERE id = ?', [req.params.id]);
    res.json({ message: 'Feature request deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- BUG REPORTS ENDPOINTS ---
app.get('/api/bugs', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const bugs = await db.all(`
      SELECT b.*, u.username as creator_username, u.display_name as creator_display_name
      FROM bug_reports b
      LEFT JOIN users u ON b.user_id = u.id
      ORDER BY b.created_at DESC
    `);
    res.json(bugs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/bugs', authenticate, upload.single('screenshot'), async (req, res) => {
  try {
    const { title, description, steps_to_reproduce, severity } = req.body;
    if (!title || !title.trim() || !description || !description.trim()) {
      return res.status(400).json({ error: 'Title and description are required' });
    }

    const validSeverities = ['low', 'medium', 'high', 'critical'];
    const finalSeverity = severity && validSeverities.includes(severity.toLowerCase()) ? severity.toLowerCase() : 'medium';

    const db = await getDb();
    const result = await db.run(
      'INSERT INTO bug_reports (title, description, steps_to_reproduce, severity, screenshot_path, user_id) VALUES (?, ?, ?, ?, ?, ?)',
      [title.trim(), description.trim(), steps_to_reproduce ? steps_to_reproduce.trim() : '', finalSeverity, req.file ? `/uploads/${req.file.filename}` : null, req.user.id]
    );

    const newBug = await db.get('SELECT * FROM bug_reports WHERE id = ?', [result.lastID]);

    // Construct base URL from referrer or host header
    const referer = req.headers.referer;
    let baseOrigin = '';
    if (referer) {
      try {
        const refUrl = new URL(referer);
        baseOrigin = refUrl.origin;
      } catch (e) {}
    }
    if (!baseOrigin) {
      baseOrigin = req.headers.origin || `${req.protocol}://${req.get('host')}`;
    }
    const linkUrl = `${baseOrigin}/#/bugs`;

    // Trigger notification
    const creatorName = req.user.display_name || req.user.username;
    let notificationBody = `Submitted by ${creatorName}\nSeverity: ${finalSeverity.toUpperCase()}\n\nDescription:\n${description.trim()}`;
    if (steps_to_reproduce && steps_to_reproduce.trim()) {
      notificationBody += `\n\nSteps to Reproduce:\n${steps_to_reproduce.trim()}`;
    }

    await sendFeatureOrBugNotification(
      'bug',
      `New Bug Report: "${title.trim()}"`,
      notificationBody,
      newBug,
      linkUrl
    );

    res.status(201).json({ id: result.lastID, message: 'Bug report submitted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/bugs/:id', authenticate, async (req, res) => {
  try {
    if (req.user.role_name !== 'Administrator') {
      return res.status(403).json({ error: 'Permission denied. Administrator access required.' });
    }
    const { status, severity } = req.body;
    
    const db = await getDb();
    const updates = [];
    const values = [];

    if (status) {
      const validStatuses = ['open', 'in_progress', 'resolved', 'closed', 'completed'];
      if (validStatuses.includes(status)) {
        updates.push('status = ?');
        if (['resolved', 'closed', 'completed'].includes(status)) {
          updates.push('completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP)');
        } else {
          updates.push('completed_at = NULL');
        }
        values.push(status);
      }
    }

    if (severity) {
      const validSeverities = ['low', 'medium', 'high', 'critical'];
      if (validSeverities.includes(severity.toLowerCase())) {
        updates.push('severity = ?');
        values.push(severity.toLowerCase());
      }
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }

    values.push(req.params.id);
    await db.run(`UPDATE bug_reports SET ${updates.join(', ')} WHERE id = ?`, values);
    res.json({ message: 'Bug report updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/bugs/:id', authenticate, async (req, res) => {
  try {
    if (req.user.role_name !== 'Administrator') {
      return res.status(403).json({ error: 'Permission denied. Administrator access required.' });
    }
    const db = await getDb();
    const existingBug = await db.get('SELECT screenshot_path FROM bug_reports WHERE id = ?', [req.params.id]);
    if (existingBug && existingBug.screenshot_path) {
      const fullPath = path.join(DATA_DIR, existingBug.screenshot_path.replace(/^\//, ''));
      if (fs.existsSync(fullPath)) {
        try { fs.unlinkSync(fullPath); } catch (e) {}
      }
    }
    await db.run('DELETE FROM bug_reports WHERE id = ?', [req.params.id]);
    res.json({ message: 'Bug report deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- WEBHOOK CALLBACK FOR STATUS UPDATES FROM HOMELAB KANBAN ---
app.post('/api/webhooks/incoming-status', async (req, res) => {
  try {
    const apiKeyHeader = req.headers['x-api-key'];
    const apiKeyQuery = req.query.api_key;
    const apiKey = apiKeyHeader || apiKeyQuery;

    const db = await getDb();
    const settings = await getSettings();
    
    if (settings.api_key && settings.api_key !== apiKey) {
      return res.status(401).json({ error: 'Unauthorized: Invalid or missing API key' });
    }

    const { external_id, link_type, status } = req.body;
    const targetId = external_id || req.body.id;
    if (!targetId || !link_type || !status) {
      return res.status(400).json({ error: 'external_id/id, link_type, and status are required' });
    }

    if (link_type === 'bug') {
      let bugStatus = 'open';
      if (status === 'in_progress') bugStatus = 'in_progress';
      else if (status === 'testing') bugStatus = 'in_progress';
      else if (status === 'completed' || status === 'done') bugStatus = 'resolved';
      else if (status === 'failed') bugStatus = 'open';
      
      if (['resolved', 'closed', 'completed'].includes(bugStatus)) {
        await db.run('UPDATE bug_reports SET status = ?, completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP) WHERE id = ?', [bugStatus, targetId]);
      } else {
        await db.run('UPDATE bug_reports SET status = ?, completed_at = NULL WHERE id = ?', [bugStatus, targetId]);
      }
      console.log(`[Callback] Updated local bug ${targetId} status to ${bugStatus}`);
    } else if (link_type === 'feature') {
      let featureStatus = 'pending';
      if (status === 'approved') featureStatus = 'approved';
      else if (status === 'in_progress') featureStatus = 'under_review';
      else if (status === 'testing') featureStatus = 'planned';
      else if (status === 'completed' || status === 'done') featureStatus = 'completed';
      else if (status === 'failed') featureStatus = 'pending';
      
      if (featureStatus === 'completed') {
        await db.run('UPDATE feature_requests SET status = ?, completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP) WHERE id = ?', [featureStatus, targetId]);
      } else {
        await db.run('UPDATE feature_requests SET status = ?, completed_at = NULL WHERE id = ?', [featureStatus, targetId]);
      }
      console.log(`[Callback] Updated local feature ${targetId} status to ${featureStatus}`);
    }

    res.json({ success: true, message: 'Status updated successfully' });
  } catch (error) {
    console.error('Webhook callback error:', error);
    res.status(500).json({ error: error.message });
  }
});

// --- OIDC & GOOGLE SSO ENDPOINTS (WITH SECURE PKCE & ONE-TIME CODE EXCHANGE FOR WEB & MOBILE APPS) ---

const SSO_STATE_TTL_MS = 10 * 60 * 1000;        // 10 minutes for pending OAuth state
const SSO_EXCHANGE_CODE_TTL_MS = 60 * 1000;     // 60 seconds for single-use token exchange ticket
const SSO_DEVICE_SESSION_TTL_MS = 10 * 60 * 1000; // 10 minutes for mobile browser polling session

const ssoPendingStates = new Map();
const ssoExchangeCodes = new Map();
const ssoDeviceSessions = new Map();

function cleanupSsoStores() {
  const now = Date.now();
  for (const [key, val] of ssoPendingStates.entries()) {
    if (!val || val.expiresAt <= now) ssoPendingStates.delete(key);
  }
  for (const [key, val] of ssoExchangeCodes.entries()) {
    if (!val || val.used || val.expiresAt <= now) ssoExchangeCodes.delete(key);
  }
  for (const [key, val] of ssoDeviceSessions.entries()) {
    if (!val || val.expiresAt <= now) ssoDeviceSessions.delete(key);
  }
}

setInterval(cleanupSsoStores, 60 * 1000).unref?.();

function generatePkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function verifyPkceCodeVerifier(codeVerifier, codeChallenge, method = 'S256') {
  if (!codeChallenge) return true;
  if (!codeVerifier || typeof codeVerifier !== 'string') return false;
  try {
    const normalizedMethod = String(method || 'S256').toUpperCase();
    const computed = normalizedMethod === 'PLAIN'
      ? codeVerifier
      : crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const a = Buffer.from(computed, 'utf8');
    const b = Buffer.from(String(codeChallenge), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch (e) {
    return false;
  }
}

function isPrivateOrLocalHostname(hostname) {
  const h = String(hostname || '').toLowerCase().trim();
  if (!h) return false;
  if (h === 'localhost' || h === '127.0.0.1' || h === '10.0.2.2' || h === '[::1]' || h === '::1') return true;
  if (h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.home') || h.endsWith('.internal')) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const match172 = h.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (match172) {
    const second = parseInt(match172[1], 10);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function validateAppRedirectUri(rawUri, req, settings = {}) {
  const trimmed = String(rawUri || '').trim();
  if (!trimmed) return null;

  const rootUrl = `${req.protocol}://${req.get('host')}`;

  // Allow relative path on this server (must start with single '/')
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
    return `${rootUrl}${trimmed}`;
  }

  // Check admin-configured allowed redirect URIs
  const configuredRaw = String(settings.sso_allowed_redirect_uris || '');
  const configuredList = configuredRaw
    .split(/[\s,;]+/)
    .map(s => s.trim())
    .filter(Boolean);

  for (const allowed of configuredList) {
    if (trimmed === allowed || trimmed.startsWith(allowed + '/') || trimmed.startsWith(allowed + '?')) {
      return trimmed;
    }
  }

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();

    // Allowed native mobile companion schemes
    const allowedCustomSchemes = [
      'familycompanion:',
      'com.jwagner.familycompanion:',
      'familyapp:',
      'capacitor:'
    ];
    if (allowedCustomSchemes.includes(protocol)) {
      return trimmed;
    }

    if (protocol === 'http:' || protocol === 'https:') {
      // Allow same origin as hosted server
      if (parsed.origin.toLowerCase() === rootUrl.toLowerCase()) {
        return trimmed;
      }
      // Allow Capacitor WebView (https://localhost), local dev servers, emulator loopback, and private LAN hosts
      if (isPrivateOrLocalHostname(parsed.hostname)) {
        return trimmed;
      }
    }
  } catch (e) {
    return null;
  }

  return null;
}

function extractSsoClientContext(req, settings = {}) {
  const rootUrl = `${req.protocol}://${req.get('host')}`;
  const explicitRedirectRaw =
    req.query.redirect_uri ||
    req.query.return_url ||
    req.query.callback_url ||
    req.query.app_redirect ||
    '';

  let redirectUri = null;
  if (explicitRedirectRaw) {
    redirectUri = validateAppRedirectUri(explicitRedirectRaw, req, settings);
    if (!redirectUri) {
      return { error: 'Invalid or unauthorized redirect_uri parameter.' };
    }
  }

  const sessionId = req.query.session_id ? String(req.query.session_id).trim() : null;
  const existingSession = sessionId ? ssoDeviceSessions.get(sessionId) : null;

  if (!redirectUri && existingSession && existingSession.redirectUri) {
    redirectUri = existingSession.redirectUri;
  }

  const sourceParam = String(req.query.source || '').toLowerCase();
  const clientParam = String(req.query.client || req.query.platform || req.query.app || '').toLowerCase();
  const mobileParam = String(req.query.mobile || '').toLowerCase();
  const userAgent = String(req.get('user-agent') || '');
  const referer = String(req.get('referer') || req.get('origin') || '').trim();

  // If no explicit redirect_uri was given and the request was not explicitly tagged as web-only,
  // check if Referer/Origin came from Capacitor Android WebView (https://localhost) or companion app origin
  if (!redirectUri && sourceParam !== 'web' && referer) {
    try {
      const refUrl = new URL(referer);
      if (refUrl.origin.toLowerCase() !== rootUrl.toLowerCase()) {
        const validatedRef = validateAppRedirectUri(refUrl.origin, req, settings);
        if (validatedRef) {
          redirectUri = validatedRef;
        }
      }
    } catch (e) {}
  }

  const isExplicitAppFlag =
    clientParam === 'android' ||
    clientParam === 'companion' ||
    clientParam === 'mobile' ||
    clientParam === 'capacitor' ||
    mobileParam === '1' ||
    mobileParam === 'true' ||
    Boolean(sessionId);

  const isAndroidWebView =
    sourceParam !== 'web' &&
    (/\bwv\b/i.test(userAgent) || /FamilyCompanionApp/i.test(userAgent));

  const isExternalRedirect =
    Boolean(redirectUri) &&
    !redirectUri.toLowerCase().startsWith(rootUrl.toLowerCase());

  const isAppRequest = isExplicitAppFlag || isAndroidWebView || isExternalRedirect;

  const clientState = req.query.state
    ? String(req.query.state)
    : (existingSession?.state || null);

  const codeChallenge = req.query.code_challenge
    ? String(req.query.code_challenge)
    : (existingSession?.codeChallenge || null);

  const codeChallengeMethod = req.query.code_challenge_method
    ? String(req.query.code_challenge_method).toUpperCase()
    : (existingSession?.codeChallengeMethod || 'S256');

  const responseMode = req.query.response_mode
    ? String(req.query.response_mode).toLowerCase()
    : null;

  return {
    rootUrl,
    redirectUri,
    isAppRequest,
    clientState,
    codeChallenge,
    codeChallengeMethod,
    sessionId,
    responseMode
  };
}

function appendParamsToRedirectUri(baseUri, paramsObj, useFragment = false) {
  try {
    const url = new URL(baseUri);
    if (useFragment) {
      const hashParams = new URLSearchParams(url.hash ? url.hash.replace(/^#/, '') : '');
      for (const [k, v] of Object.entries(paramsObj)) {
        if (v !== undefined && v !== null && v !== '') hashParams.set(k, String(v));
      }
      url.hash = hashParams.toString();
    } else {
      for (const [k, v] of Object.entries(paramsObj)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      }
    }
    return url.toString();
  } catch (e) {
    const sep = baseUri.includes('?') ? '&' : '?';
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(paramsObj)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    return `${baseUri}${sep}${qs.toString()}`;
  }
}

function renderMobileSsoHandoffPage(res, { exchangeCode, provider, clientState, rootUrl, customRedirectUri }) {
  const paramsObj = {
    code: exchangeCode,
    auth_code: exchangeCode,
    sso_provider: provider,
    server: rootUrl,
    ...(clientState ? { state: clientState } : {})
  };

  const deepLinkUri = customRedirectUri && !customRedirectUri.startsWith('http')
    ? appendParamsToRedirectUri(customRedirectUri, paramsObj)
    : appendParamsToRedirectUri('familycompanion://auth/callback', paramsObj);

  const capacitorUrl = appendParamsToRedirectUri('https://localhost/', paramsObj);
  const queryStr = new URLSearchParams(paramsObj).toString();
  const intentUrl = `intent://auth/callback?${queryStr}#Intent;scheme=familycompanion;package=com.jwagner.familycompanion;end`;

  const safePayloadJson = JSON.stringify({
    type: 'FAMILY_APP_SSO_CALLBACK',
    code: exchangeCode,
    auth_code: exchangeCode,
    sso_provider: provider,
    state: clientState || null,
    server: rootUrl
  }).replace(/</g, '\\u003c');

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');

  return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="referrer" content="no-referrer" />
  <title>Authentication Complete - Family Companion</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #111318;
      color: #e2e2e9;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      padding: 24px;
      box-sizing: border-box;
    }
    .card {
      max-width: 400px;
      width: 100%;
      background: #1d2024;
      border: 1px solid rgba(168, 199, 250, 0.2);
      border-radius: 28px;
      padding: 32px 24px;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
    }
    .badge {
      width: 56px;
      height: 56px;
      border-radius: 20px;
      background: rgba(59, 130, 246, 0.15);
      color: #60a5fa;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 28px;
      margin-bottom: 16px;
    }
    h1 { font-size: 20px; margin: 0 0 8px; font-weight: 600; }
    p { font-size: 13px; color: #93969f; line-height: 1.5; margin: 0 0 24px; }
    .btn {
      display: block;
      width: 100%;
      padding: 14px 20px;
      border-radius: 9999px;
      background: #2563eb;
      color: #ffffff;
      font-weight: 600;
      font-size: 14px;
      text-decoration: none;
      margin-bottom: 12px;
      box-sizing: border-box;
    }
    .btn-secondary {
      display: block;
      width: 100%;
      padding: 12px 20px;
      border-radius: 9999px;
      background: transparent;
      border: 1px solid #44474f;
      color: #c4c6d0;
      font-weight: 500;
      font-size: 13px;
      text-decoration: none;
      box-sizing: border-box;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">&#10003;</div>
    <h1>Sign-In Verified</h1>
    <p>Returning your secure one-time authorization ticket to the Family Companion app...</p>
    <a id="deepLinkBtn" class="btn" href="${deepLinkUri}">Return to Family Companion</a>
    <a id="intentBtn" class="btn-secondary" href="${intentUrl}">Open Android App</a>
  </div>
  <script>
    (function() {
      var payload = ${safePayloadJson};
      var deepLink = ${JSON.stringify(deepLinkUri)};
      var capLink = ${JSON.stringify(capacitorUrl)};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, '*');
        }
        if (window.parent && window.parent !== window) {
          window.parent.postMessage(payload, '*');
        }
      } catch (e) {}

      var ua = navigator.userAgent || '';
      var isAndroidWv = /\\bwv\\b/i.test(ua) || Boolean(window.Capacitor);
      if (isAndroidWv) {
        window.location.replace(capLink);
      } else {
        setTimeout(function() {
          window.location.href = deepLink;
        }, 100);
      }
    })();
  </script>
</body>
</html>`);
}

async function beginSsoLoginFlow(req, res, provider) {
  cleanupSsoStores();
  const settings = await getSettings();

  if (provider === 'oidc' && settings.oidc_enabled !== 'true') {
    return res.status(400).send('OIDC authentication is disabled.');
  }
  if (provider === 'google' && settings.google_sso_enabled !== 'true') {
    return res.status(400).send('Google authentication is disabled.');
  }

  const clientCtx = extractSsoClientContext(req, settings);
  if (clientCtx.error) {
    return res.status(400).json({ error: clientCtx.error });
  }

  if (clientCtx.isAppRequest && settings.sso_mobile_enabled === 'false') {
    return res.status(403).json({ error: 'Mobile/Companion SSO authentication is disabled on this server.' });
  }

  const serverState = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(16).toString('hex');
  const { verifier: upstreamCodeVerifier, challenge: upstreamCodeChallenge } = generatePkcePair();

  ssoPendingStates.set(serverState, {
    state: serverState,
    provider,
    clientState: clientCtx.clientState,
    redirectUri: clientCtx.redirectUri,
    isAppRequest: clientCtx.isAppRequest,
    codeChallenge: clientCtx.codeChallenge,
    codeChallengeMethod: clientCtx.codeChallengeMethod || 'S256',
    sessionId: clientCtx.sessionId,
    responseMode: clientCtx.responseMode,
    upstreamCodeVerifier,
    nonce,
    rootUrl: clientCtx.rootUrl,
    createdAt: Date.now(),
    expiresAt: Date.now() + SSO_STATE_TTL_MS
  });

  // Bind state in an HttpOnly SameSite=Lax cookie for additional CSRF defense
  const stateSig = crypto.createHmac('sha256', JWT_SECRET).update(serverState).digest('hex');
  res.setHeader(
    'Set-Cookie',
    `family_sso_state=${serverState}.${stateSig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600`
  );
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');

  if (provider === 'oidc') {
    const callbackUri = (settings.oidc_redirect_uri && settings.oidc_redirect_uri.trim())
      ? settings.oidc_redirect_uri.trim()
      : `${clientCtx.rootUrl}/api/auth/oidc/callback`;
    const authParams = new URLSearchParams({
      client_id: settings.oidc_client_id,
      response_type: 'code',
      redirect_uri: callbackUri,
      response_mode: 'query',
      scope: 'openid profile email',
      state: serverState,
      nonce,
      code_challenge: upstreamCodeChallenge,
      code_challenge_method: 'S256'
    });
    const authUrl = `https://login.microsoftonline.com/${settings.oidc_tenant_id}/oauth2/v2.0/authorize?${authParams.toString()}`;
    return res.redirect(authUrl);
  } else {
    const callbackUri = `${clientCtx.rootUrl}/api/auth/google/callback`;
    const authParams = new URLSearchParams({
      client_id: settings.google_client_id,
      response_type: 'code',
      redirect_uri: callbackUri,
      scope: 'openid profile email',
      state: serverState,
      nonce,
      code_challenge: upstreamCodeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account'
    });
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${authParams.toString()}`;
    return res.redirect(authUrl);
  }
}

async function completeSsoLoginCallback(req, res, provider) {
  cleanupSsoStores();

  if (req.query.error) {
    const errDesc = req.query.error_description || req.query.error;
    return res.status(400).send(`SSO provider returned an error: ${errDesc}`);
  }

  const code = req.query.code;
  if (!code) {
    return res.status(400).send(`Authorization code missing from ${provider.toUpperCase()} SSO callback`);
  }

  const rawState = req.query.state ? String(req.query.state) : '';
  const pending = rawState ? ssoPendingStates.get(rawState) : null;
  if (!pending || pending.provider !== provider || pending.expiresAt <= Date.now()) {
    if (rawState) ssoPendingStates.delete(rawState);
    return res.status(400).send('Invalid or expired SSO authentication state. Please return to the app and try signing in again.');
  }

  // Consume state immediately so it cannot be replayed
  ssoPendingStates.delete(rawState);

  try {
    const settings = await getSettings();
    const rootUrl = pending.rootUrl || `${req.protocol}://${req.get('host')}`;

    let tokenData;
    if (provider === 'oidc') {
      const callbackUri = (settings.oidc_redirect_uri && settings.oidc_redirect_uri.trim())
        ? settings.oidc_redirect_uri.trim()
        : `${rootUrl}/api/auth/oidc/callback`;
      const tokenUrl = `https://login.microsoftonline.com/${settings.oidc_tenant_id}/oauth2/v2.0/token`;
      const tokenBody = new URLSearchParams({
        client_id: settings.oidc_client_id,
        scope: 'openid profile email',
        code: String(code),
        redirect_uri: callbackUri,
        grant_type: 'authorization_code',
        client_secret: settings.oidc_client_secret,
        code_verifier: pending.upstreamCodeVerifier
      });

      const tokenRes = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString()
      });

      if (!tokenRes.ok) {
        throw new Error(`Token endpoint responded with status ${tokenRes.status}: ${await tokenRes.text()}`);
      }
      tokenData = await tokenRes.json();
    } else {
      const callbackUri = `${rootUrl}/api/auth/google/callback`;
      const tokenUrl = 'https://oauth2.googleapis.com/token';
      const tokenBody = new URLSearchParams({
        client_id: settings.google_client_id,
        client_secret: settings.google_client_secret,
        code: String(code),
        redirect_uri: callbackUri,
        grant_type: 'authorization_code',
        code_verifier: pending.upstreamCodeVerifier
      });

      const tokenRes = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString()
      });

      if (!tokenRes.ok) {
        throw new Error(`Token endpoint responded with status ${tokenRes.status}: ${await tokenRes.text()}`);
      }
      tokenData = await tokenRes.json();
    }

    const idToken = tokenData.id_token;
    if (!idToken) {
      throw new Error('Identity provider did not return an id_token.');
    }

    const base64Url = idToken.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const idPayload = JSON.parse(Buffer.from(base64, 'base64').toString('utf8'));

    if (pending.nonce && idPayload.nonce && idPayload.nonce !== pending.nonce) {
      throw new Error('OIDC nonce mismatch.');
    }

    const email = idPayload.email || idPayload.preferred_username || idPayload.upn;
    if (!email) {
      return res.status(400).send('SSO login payload did not contain an email or username identifier.');
    }

    const db = await getDb();
    let user = await getUserByUsername(email);

    if (!user) {
      const autoProvision = provider === 'oidc'
        ? settings.oidc_auto_provision !== 'false' && settings.oidc_auto_provision === 'true'
        : settings.google_auto_provision !== 'false' && settings.google_auto_provision === 'true';

      if (!autoProvision) {
        if (pending.sessionId && ssoDeviceSessions.has(pending.sessionId)) {
          ssoDeviceSessions.set(pending.sessionId, {
            ...ssoDeviceSessions.get(pending.sessionId),
            status: 'failed',
            error: 'Auto-provisioning is disabled and no local account matches this email.'
          });
        }
        return res.status(403).send('Auto-provisioning is disabled and no local account matches this email.');
      }

      const roleName = (provider === 'oidc' ? settings.oidc_default_role : settings.google_default_role) || 'Viewer';
      const role = await db.get('SELECT id FROM roles WHERE name = ?', [roleName]);
      const roleId = role ? role.id : null;

      const dummyPassword = crypto.randomBytes(32).toString('hex');
      const displayName = idPayload.name || email.split('@')[0];
      const pictureUrl = idPayload.picture || idPayload.avatar_url || idPayload.photo || null;
      const authProviderName = provider === 'oidc' ? 'sso' : 'google';

      const newUserId = await createUser(email, dummyPassword, roleId, displayName, authProviderName);
      if (pictureUrl) {
        await db.run('UPDATE users SET picture_url = ?, email = ? WHERE id = ?', [pictureUrl, email, newUserId]);
      } else {
        await db.run('UPDATE users SET email = ? WHERE id = ?', [email, newUserId]);
      }
      user = await getUserById(newUserId);
    }

    // Resolve SSO profile picture from ID token claims or provider userinfo/Graph photo endpoint
    let resolvedSsoPicture = idPayload.picture || idPayload.avatar_url || idPayload.photo || null;
    if (!resolvedSsoPicture && tokenData.access_token) {
      try {
        if (provider === 'google') {
          const uiRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
            headers: { Authorization: `Bearer ${tokenData.access_token}` }
          });
          if (uiRes.ok) {
            const uiData = await uiRes.json();
            if (uiData?.picture) resolvedSsoPicture = uiData.picture;
          }
        } else if (provider === 'oidc') {
          // 1. Try Microsoft OIDC userinfo endpoint
          const uiRes = await fetch('https://graph.microsoft.com/oidc/userinfo', {
            headers: { Authorization: `Bearer ${tokenData.access_token}` }
          });
          if (uiRes.ok) {
            const uiData = await uiRes.json();
            if (uiData?.picture && typeof uiData.picture === 'string' && uiData.picture.startsWith('http')) {
              resolvedSsoPicture = uiData.picture;
            }
          }
          // 2. Try Microsoft Graph profile photo binary and cache locally under /uploads
          if (!resolvedSsoPicture) {
            const photoRes = await fetch('https://graph.microsoft.com/v1.0/me/photo/$value', {
              headers: { Authorization: `Bearer ${tokenData.access_token}` }
            });
            if (photoRes.ok) {
              const contentType = photoRes.headers.get('content-type') || 'image/jpeg';
              if (contentType.startsWith('image/')) {
                const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
                const avatarBuf = Buffer.from(await photoRes.arrayBuffer());
                if (avatarBuf.length > 0 && avatarBuf.length <= 5 * 1024 * 1024) {
                  const avatarFilename = `sso-avatar-${user.id}.${ext}`;
                  fs.writeFileSync(path.join(UPLOADS_DIR, avatarFilename), avatarBuf);
                  resolvedSsoPicture = `/uploads/${avatarFilename}`;
                }
              }
            }
          }
        }
      } catch (picErr) {
        console.warn(`[SSO] Optional profile picture fetch skipped for ${provider}:`, picErr.message);
      }
    }

    // Keep email & SSO picture_url synced (preserve manually uploaded non-SSO local images)
    {
      const updates = [];
      const vals = [];
      if (!user.email && email.includes('@')) {
        updates.push('email = ?');
        vals.push(email);
      }
      const canSyncPicture =
        !user.picture_url ||
        user.picture_url.startsWith('http') ||
        user.picture_url.startsWith('/uploads/sso-avatar-');
      if (resolvedSsoPicture && canSyncPicture && user.picture_url !== resolvedSsoPicture) {
        updates.push('picture_url = ?');
        vals.push(resolvedSsoPicture);
      }
      if (updates.length > 0) {
        vals.push(user.id);
        await db.run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, vals);
        user = await getUserById(user.id);
      }
    }

    await syncUserAsContact(user);

    const appToken = generateToken({ id: user.id, username: user.username });
    const formattedUser = formatAuthenticatedUser(user);

    // Issue a short-lived (60s), single-use, 256-bit opaque authorization exchange code
    // so the raw JWT bearer token is NEVER exposed in URL query strings, browser history, or server logs.
    const exchangeCode = crypto.randomBytes(32).toString('hex');
    ssoExchangeCodes.set(exchangeCode, {
      code: exchangeCode,
      token: appToken,
      user: formattedUser,
      provider,
      clientState: pending.clientState,
      codeChallenge: pending.codeChallenge,
      codeChallengeMethod: pending.codeChallengeMethod || 'S256',
      sessionId: pending.sessionId,
      createdAt: Date.now(),
      expiresAt: Date.now() + SSO_EXCHANGE_CODE_TTL_MS,
      used: false
    });

    if (pending.sessionId) {
      ssoDeviceSessions.set(pending.sessionId, {
        sessionId: pending.sessionId,
        provider,
        status: 'authenticated',
        code: exchangeCode,
        state: pending.clientState || null,
        codeChallenge: pending.codeChallenge || null,
        codeChallengeMethod: pending.codeChallengeMethod || 'S256',
        expiresAt: Date.now() + SSO_EXCHANGE_CODE_TTL_MS
      });
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');

    // 1. Standard Hosted Web App login flow
    if (!pending.isAppRequest && !pending.redirectUri) {
      return res.redirect(`/?auth_code=${encodeURIComponent(exchangeCode)}`);
    }

    // 2. HTTP/HTTPS App Redirect URI (e.g. Capacitor https://localhost or companion web origin)
    if (
      pending.redirectUri &&
      (pending.redirectUri.startsWith('http://') || pending.redirectUri.startsWith('https://')) &&
      pending.responseMode !== 'page'
    ) {
      const targetUrl = appendParamsToRedirectUri(
        pending.redirectUri,
        {
          code: exchangeCode,
          auth_code: exchangeCode,
          sso_provider: provider,
          server: rootUrl,
          ...(pending.clientState ? { state: pending.clientState } : {})
        },
        pending.responseMode === 'fragment'
      );
      return res.redirect(targetUrl);
    }

    // 3. Native Custom Scheme (familycompanion://) or Standalone Mobile Browser Handoff
    return renderMobileSsoHandoffPage(res, {
      exchangeCode,
      provider,
      clientState: pending.clientState,
      rootUrl,
      customRedirectUri: pending.redirectUri
    });
  } catch (error) {
    console.error(`${provider.toUpperCase()} SSO callback failed:`, error);
    if (pending?.sessionId) {
      ssoDeviceSessions.set(pending.sessionId, {
        sessionId: pending.sessionId,
        provider,
        status: 'failed',
        error: error.message,
        expiresAt: Date.now() + 60 * 1000
      });
    }
    return res.status(500).send(`${provider.toUpperCase()} SSO authentication callback failed: ${error.message}`);
  }
}

// POST or GET /api/auth/sso/init - Pre-initialize a mobile/companion SSO session (supports PKCE & polling)
const handleSsoInit = async (req, res) => {
  try {
    cleanupSsoStores();
    const settings = await getSettings();
    const params = { ...(req.query || {}), ...(req.body || {}) };
    const provider = String(params.provider || 'oidc').toLowerCase() === 'google' ? 'google' : 'oidc';

    if (provider === 'oidc' && settings.oidc_enabled !== 'true') {
      return res.status(400).json({ error: 'OIDC authentication is disabled.' });
    }
    if (provider === 'google' && settings.google_sso_enabled !== 'true') {
      return res.status(400).json({ error: 'Google SSO authentication is disabled.' });
    }
    if (settings.sso_mobile_enabled === 'false') {
      return res.status(403).json({ error: 'Mobile/Companion SSO authentication is disabled.' });
    }

    let redirectUri = null;
    if (params.redirect_uri) {
      redirectUri = validateAppRedirectUri(params.redirect_uri, req, settings);
      if (!redirectUri) {
        return res.status(400).json({ error: 'Invalid or unauthorized redirect_uri.' });
      }
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    const clientState = params.state ? String(params.state) : crypto.randomBytes(16).toString('hex');
    const codeChallenge = params.code_challenge ? String(params.code_challenge) : null;
    const codeChallengeMethod = params.code_challenge_method ? String(params.code_challenge_method).toUpperCase() : 'S256';

    ssoDeviceSessions.set(sessionId, {
      sessionId,
      provider,
      status: 'pending',
      state: clientState,
      redirectUri,
      codeChallenge,
      codeChallengeMethod,
      createdAt: Date.now(),
      expiresAt: Date.now() + SSO_DEVICE_SESSION_TTL_MS
    });

    const rootUrl = `${req.protocol}://${req.get('host')}`;
    const loginParams = new URLSearchParams({
      session_id: sessionId,
      client: 'android',
      state: clientState
    });
    if (redirectUri) loginParams.set('redirect_uri', redirectUri);
    if (codeChallenge) {
      loginParams.set('code_challenge', codeChallenge);
      loginParams.set('code_challenge_method', codeChallengeMethod);
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      success: true,
      provider,
      session_id: sessionId,
      state: clientState,
      login_url: `${rootUrl}/api/auth/${provider}/login?${loginParams.toString()}`,
      poll_url: `${rootUrl}/api/auth/sso/poll/${sessionId}`,
      exchange_url: `${rootUrl}/api/auth/sso/exchange`,
      expires_in: Math.floor(SSO_DEVICE_SESSION_TTL_MS / 1000)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

app.post('/api/auth/sso/init', handleSsoInit);
app.get('/api/auth/sso/init', handleSsoInit);

// GET /api/auth/sso/poll/:sessionId & POST /api/auth/sso/poll - Poll status of an out-of-band mobile SSO session
const handleSsoPoll = (req, res) => {
  cleanupSsoStores();
  const sessionId = String(req.params.sessionId || req.body?.session_id || req.query?.session_id || '').trim();
  if (!sessionId) {
    return res.status(400).json({ error: 'Missing session_id' });
  }

  const session = ssoDeviceSessions.get(sessionId);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');

  if (!session || session.expiresAt <= Date.now()) {
    ssoDeviceSessions.delete(sessionId);
    return res.status(404).json({ status: 'expired', error: 'SSO session expired or not found' });
  }

  if (session.status === 'failed') {
    ssoDeviceSessions.delete(sessionId);
    return res.status(403).json({ status: 'failed', error: session.error || 'SSO authentication failed' });
  }

  if (session.status === 'authenticated' && session.code) {
    return res.json({
      status: 'authenticated',
      code: session.code,
      auth_code: session.code,
      provider: session.provider,
      state: session.state || null
    });
  }

  return res.json({ status: 'pending' });
};

app.get('/api/auth/sso/poll/:sessionId', handleSsoPoll);
app.post('/api/auth/sso/poll', handleSsoPoll);

// POST /api/auth/sso/exchange (and aliases) - Exchange one-time authorization code (+ PKCE verifier) for JWT token
const handleSsoTokenExchange = (req, res) => {
  cleanupSsoStores();
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');

  const rawCode = String(req.body?.code || req.body?.auth_code || req.query?.code || '').trim();
  const codeVerifier = req.body?.code_verifier || req.query?.code_verifier || '';

  if (!rawCode) {
    return res.status(400).json({ error: 'Authorization exchange code is required' });
  }

  const ticket = ssoExchangeCodes.get(rawCode);
  if (!ticket || ticket.used || ticket.expiresAt <= Date.now()) {
    ssoExchangeCodes.delete(rawCode);
    return res.status(401).json({ error: 'Invalid, expired, or already used authorization code' });
  }

  // Strictly single-use: invalidate and remove immediately before returning
  ticket.used = true;
  ssoExchangeCodes.delete(rawCode);

  if (ticket.sessionId) {
    ssoDeviceSessions.delete(ticket.sessionId);
  }

  // Verify PKCE code_verifier if a code_challenge was registered during login initiation
  if (ticket.codeChallenge) {
    const pkceValid = verifyPkceCodeVerifier(codeVerifier, ticket.codeChallenge, ticket.codeChallengeMethod);
    if (!pkceValid) {
      return res.status(401).json({ error: 'PKCE code_verifier verification failed' });
    }
  }

  return res.json({
    success: true,
    token: ticket.token,
    token_type: 'Bearer',
    expires_in: 86400,
    provider: ticket.provider,
    state: ticket.clientState || null,
    user: ticket.user
  });
};

app.post('/api/auth/sso/exchange', handleSsoTokenExchange);
app.post('/api/auth/exchange', handleSsoTokenExchange);
app.post('/api/auth/token', handleSsoTokenExchange);

app.get('/api/auth/oidc/config', async (req, res) => {
  try {
    const settings = await getSettings();
    res.json({
      oidc_enabled: settings.oidc_enabled === 'true',
      oidc_client_id: settings.oidc_client_id || '',
      oidc_tenant_id: settings.oidc_tenant_id || '',
      oidc_discovery_url: settings.oidc_discovery_url || '',
      sso_mobile_enabled: settings.sso_mobile_enabled !== 'false',
      supports_pkce: true,
      supports_code_exchange: true,
      supports_device_session: true,
      login_endpoint: '/api/auth/oidc/login',
      init_endpoint: '/api/auth/sso/init',
      exchange_endpoint: '/api/auth/sso/exchange',
      poll_endpoint: '/api/auth/sso/poll'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/auth/oidc/login', async (req, res) => {
  try {
    await beginSsoLoginFlow(req, res, 'oidc');
  } catch (error) {
    res.status(500).send('OIDC login redirection failed: ' + error.message);
  }
});

app.get('/api/auth/oidc/callback', async (req, res) => {
  await completeSsoLoginCallback(req, res, 'oidc');
});

// --- GOOGLE SSO ENDPOINTS ---

app.get('/api/auth/google/config', async (req, res) => {
  try {
    const settings = await getSettings();
    res.json({
      google_sso_enabled: settings.google_sso_enabled === 'true',
      google_client_id: settings.google_client_id || '',
      sso_mobile_enabled: settings.sso_mobile_enabled !== 'false',
      supports_pkce: true,
      supports_code_exchange: true,
      supports_device_session: true,
      login_endpoint: '/api/auth/google/login',
      init_endpoint: '/api/auth/sso/init',
      exchange_endpoint: '/api/auth/sso/exchange',
      poll_endpoint: '/api/auth/sso/poll'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/auth/google/login', async (req, res) => {
  try {
    await beginSsoLoginFlow(req, res, 'google');
  } catch (error) {
    res.status(500).send('Google login redirection failed: ' + error.message);
  }
});

app.get('/api/auth/google/callback', async (req, res) => {
  await completeSsoLoginCallback(req, res, 'google');
});

// --- MICROSOFT CALENDAR INTEGRATION ---

app.get('/api/auth/ms-calendar/list-login', authenticate, async (req, res) => {
  try {
    const settings = await getSettings();
    if (!settings.oidc_tenant_id || !settings.oidc_client_id) {
      return res.status(400).send('Microsoft 365 SSO settings are not configured. Please configure them in Settings > SSO.');
    }
    const rootUrl = `${req.protocol}://${req.get('host')}`;
    const redirectUri = encodeURIComponent(`${rootUrl}/api/auth/ms-calendar/callback`);
    
    // We send user ID encoded in the state parameter
    const state = Buffer.from(JSON.stringify({ userId: req.user.id, action: 'list_calendars' })).toString('base64');
    const scope = encodeURIComponent('offline_access https://graph.microsoft.com/Calendars.ReadWrite https://graph.microsoft.com/Tasks.ReadWrite');
    
    const authUrl = `https://login.microsoftonline.com/${settings.oidc_tenant_id}/oauth2/v2.0/authorize?client_id=${settings.oidc_client_id}&response_type=code&redirect_uri=${redirectUri}&response_mode=query&scope=${scope}&state=${state}`;
    
    res.redirect(authUrl);
  } catch (error) {
    res.status(500).send('Microsoft Calendar redirect failed: ' + error.message);
  }
});

app.get('/api/auth/ms-calendar/login', authenticate, async (req, res) => {
  try {
    const settings = await getSettings();
    if (!settings.oidc_tenant_id || !settings.oidc_client_id) {
      return res.status(400).send('Microsoft 365 SSO settings are not configured. Please configure them in Settings > SSO.');
    }
    const rootUrl = `${req.protocol}://${req.get('host')}`;
    const redirectUri = encodeURIComponent(`${rootUrl}/api/auth/ms-calendar/callback`);
    
    const state = Buffer.from(JSON.stringify({ userId: req.user.id, action: 'sync_menu' })).toString('base64');
    const scope = encodeURIComponent('offline_access https://graph.microsoft.com/Calendars.ReadWrite https://graph.microsoft.com/Tasks.ReadWrite');
    
    const authUrl = `https://login.microsoftonline.com/${settings.oidc_tenant_id}/oauth2/v2.0/authorize?client_id=${settings.oidc_client_id}&response_type=code&redirect_uri=${redirectUri}&response_mode=query&scope=${scope}&state=${state}`;
    
    res.redirect(authUrl);
  } catch (error) {
    res.status(500).send('Microsoft Calendar redirect failed: ' + error.message);
  }
});

app.get('/api/auth/ms-calendar/callback', async (req, res) => {
  const code = req.query.code;
  const stateStr = req.query.state;
  if (!code || !stateStr) {
    return res.status(400).send('Authorization code or state query param missing.');
  }

  try {
    const state = JSON.parse(Buffer.from(stateStr, 'base64').toString('utf8'));
    const { userId, action } = state;
    
    const settings = await getSettings();
    const rootUrl = `${req.protocol}://${req.get('host')}`;
    const redirectUri = `${rootUrl}/api/auth/ms-calendar/callback`;
    
    const tokenUrl = `https://login.microsoftonline.com/${settings.oidc_tenant_id}/oauth2/v2.0/token`;
    const tokenBody = new URLSearchParams({
      client_id: settings.oidc_client_id,
      scope: 'offline_access https://graph.microsoft.com/Calendars.ReadWrite https://graph.microsoft.com/Tasks.ReadWrite',
      code: code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      client_secret: settings.oidc_client_secret
    });

    const tokenRes = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString()
    });

    if (!tokenRes.ok) {
      throw new Error(`Token endpoint responded with status ${tokenRes.status}`);
    }

    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;
    const refreshToken = tokenData.refresh_token;
    const expiresAt = Date.now() + (tokenData.expires_in * 1000);

    const db = await getDb();
    await db.run(
      'UPDATE users SET m365_access_token = ?, m365_refresh_token = ?, m365_token_expires_at = ? WHERE id = ?',
      [accessToken, refreshToken || null, expiresAt, userId]
    );

    // If callback is for listing calendars
    if (action === 'list_calendars') {
      const graphRes = await fetch('https://graph.microsoft.com/v1.0/me/calendars?$select=id,name,canEdit', {
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });
      if (graphRes.ok) {
        const calData = await graphRes.json();
        const writableCalendars = (calData.value || []).filter(c => c.canEdit);
        
        res.redirect(`/?calendars_list=success&calendars_data=${encodeURIComponent(JSON.stringify(writableCalendars))}`);
      } else {
        res.redirect(`/?calendars_list=error&details=graph_failed`);
      }
    } else {
      res.redirect(`/?calendar_sync=success`);
    }
  } catch (error) {
    console.error('MS Calendar callback error:', error);
    res.redirect(`/?calendar_sync=error&details=${encodeURIComponent(error.message)}`);
  }
});

app.get('/api/users/calendars', authenticate, async (req, res) => {
  try {
    const settings = await getSettings();
    if (!settings.oidc_tenant_id || !settings.oidc_client_id) {
      return res.status(400).json({ error: 'Microsoft 365 SSO settings are not configured. Please configure them in Settings > SSO.' });
    }

    const token = await getValidM365Token(req.user.id);
    if (!token) {
      return res.status(401).json({ needs_auth: true, login_type: 'ms-calendar' });
    }

    const graphRes = await fetch('https://graph.microsoft.com/v1.0/me/calendars?$select=id,name,canEdit', {
      headers: { 'Authorization': `Bearer ${token}` }
    });

    if (graphRes.ok) {
      const data = await graphRes.json();
      const writable = (data.value || []).filter(c => c.canEdit);
      res.json({ calendars: writable });
    } else {
      const text = await graphRes.text();
      res.status(graphRes.status).json({ error: text });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/users/calendar-sync-mappings', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const user = await db.get('SELECT calendar_guid, calendar_sync_mappings FROM users WHERE id = ?', [req.user.id]);
    let mappings = {};
    if (user?.calendar_sync_mappings) {
      try {
        mappings = JSON.parse(user.calendar_sync_mappings);
      } catch (e) {}
    }
    if (!mappings.events && user?.calendar_guid) {
      mappings.events = user.calendar_guid;
    }
    res.json({ mappings, calendar_guid: user?.calendar_guid || '' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users/calendar-sync', authenticate, async (req, res) => {
  try {
    const { calendarId, mappings } = req.body;
    const db = await getDb();
    const mappingsStr = mappings ? (typeof mappings === 'string' ? mappings : JSON.stringify(mappings)) : null;
    const primaryGuid = mappings?.events !== undefined ? (mappings.events || null) : (calendarId || null);

    await db.run(
      'UPDATE users SET calendar_guid = ?, calendar_sync_mappings = ? WHERE id = ?',
      [primaryGuid, mappingsStr, req.user.id]
    );
    res.json({ message: 'Calendar sync configuration updated' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});



// --- TODO LISTS & TASKS API ---

app.get('/api/todo/all-tasks', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const tasks = await db.all(`
      SELECT t.*, l.name as list_name, l.list_type 
      FROM todo_tasks t
      JOIN todo_lists l ON t.list_id = l.id
      ORDER BY t.due_date ASC, t.id DESC
    `);
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/todo/assignees', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const users = await db.all("SELECT id, username, display_name FROM users ORDER BY username ASC");
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/todo/lists', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const lists = await db.all("SELECT * FROM todo_lists ORDER BY name ASC");
    res.json(lists);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/todo/lists', authenticate, async (req, res) => {
  try {
    const { name, description, list_type } = req.body;
    if (!name) return res.status(400).json({ error: 'List name is required' });
    const db = await getDb();
    const result = await db.run(
      "INSERT INTO todo_lists (name, description, list_type) VALUES (?, ?, ?)",
      [name, description || '', list_type || 'local']
    );
    res.status(201).json({ id: result.lastID, name, description, list_type: list_type || 'local' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/todo/lists/:id', authenticate, async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ error: 'List name is required' });
    const db = await getDb();
    const existing = await db.get("SELECT * FROM todo_lists WHERE id = ?", [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'List not found' });
    await db.run(
      "UPDATE todo_lists SET name = ?, description = ? WHERE id = ?",
      [name, description !== undefined ? description : existing.description, req.params.id]
    );
    const updated = await db.get("SELECT * FROM todo_lists WHERE id = ?", [req.params.id]);
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/todo/lists/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    await db.run("DELETE FROM todo_lists WHERE id = ?", [req.params.id]);
    res.json({ message: 'List deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/todo/lists/:listId/tasks', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const tasks = await db.all(`
      SELECT t.*, u.display_name as assignee_name, u.username as assignee_username
      FROM todo_tasks t
      LEFT JOIN users u ON t.assigned_to = u.id
      WHERE t.list_id = ?
      ORDER BY t.status DESC, t.due_date ASC, t.id DESC
    `, [req.params.listId]);
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/todo/tasks/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const task = await db.get(`
      SELECT t.*, u.display_name as assignee_name, u.username as assignee_username
      FROM todo_tasks t
      LEFT JOIN users u ON t.assigned_to = u.id
      WHERE t.id = ?
    `, [req.params.id]);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    res.json(task);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/todo/lists/:listId/tasks', authenticate, async (req, res) => {
  try {
    const { title, description, assigned_to, due_date } = req.body;
    const listId = req.params.listId;
    if (!title) return res.status(400).json({ error: 'Task title is required' });
    
    const db = await getDb();
    const list = await db.get("SELECT * FROM todo_lists WHERE id = ?", [listId]);
    if (!list) return res.status(404).json({ error: 'List not found' });
    
    // For M365 synced lists, auto assign to the authenticated user
    const assignedUser = list.list_type === 'm365' ? req.user.id : (assigned_to || null);
    
    const result = await db.run(
      "INSERT INTO todo_tasks (list_id, title, description, assigned_to, due_date) VALUES (?, ?, ?, ?, ?)",
      [listId, title, description || '', assignedUser, due_date || null]
    );
    res.status(201).json({ id: result.lastID, title, description, assigned_to: assignedUser, due_date });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/todo/tasks/:id', authenticate, async (req, res) => {
  req.params.id = String(req.params.id).replace(/^todo-/, '');
  if (req.body.status === undefined && (req.body.is_completed !== undefined || req.body.completed !== undefined)) {
    req.body.status = (req.body.is_completed || req.body.completed) ? 'completed' : 'pending';
  }
  try {
    const { title, description, assigned_to, status, due_date } = req.body;
    const db = await getDb();
    
    const task = await db.get("SELECT t.*, l.list_type FROM todo_tasks t JOIN todo_lists l ON t.list_id = l.id WHERE t.id = ?", [req.params.id]);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    
    const assignedUser = task.list_type === 'm365' ? req.user.id : (assigned_to !== undefined ? assigned_to : task.assigned_to);
    
    await db.run(
      "UPDATE todo_tasks SET title = ?, description = ?, assigned_to = ?, status = ?, due_date = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [
        title !== undefined ? title : task.title,
        description !== undefined ? description : task.description,
        assignedUser,
        status !== undefined ? status : task.status,
        due_date !== undefined ? due_date : task.due_date,
        req.params.id
      ]
    );
    res.json({ message: 'Task updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/todo/tasks/:id', authenticate, async (req, res) => {
  req.params.id = String(req.params.id).replace(/^todo-/, '');
  try {
    const db = await getDb();
    const task = await db.get("SELECT t.*, l.list_type, l.m365_list_id FROM todo_tasks t JOIN todo_lists l ON t.list_id = l.id WHERE t.id = ?", [req.params.id]);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    
    // Delete local task
    await db.run("DELETE FROM todo_tasks WHERE id = ?", [req.params.id]);
    
    // If it's a synced M365 task, delete it in Microsoft Graph too!
    if (task.list_type === 'm365' && task.m365_task_id) {
      const token = await getValidM365Token(req.user.id);
      if (token) {
        await fetch(`https://graph.microsoft.com/v1.0/me/todo/lists/${task.m365_list_id}/tasks/${task.m365_task_id}`, {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${token}` }
        });
      }
    }
    
    res.json({ message: 'Task deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/todo/sync', authenticate, async (req, res) => {
  try {
    await syncTasksForUser(req.user.id);
    const db = await getDb();
    const user = await db.get("SELECT calendar_guid FROM users WHERE id = ?", [req.user.id]);
    if (user && user.calendar_guid) {
      await syncCalendarForUser(req.user.id);
    }
    res.json({ message: 'Synchronization triggered successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// --- CALENDAR EVENTS API ---

app.get('/api/calendar/events', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const events = await db.all("SELECT * FROM calendar_events ORDER BY start_time ASC");
    res.json(events);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function getUnifiedUpcomingEventsList(userId) {
  const db = await getDb();
  
  // 1. Fetch standard events from calendar_events
  const calendarEvents = await db.all("SELECT * FROM calendar_events");
  
  // 2. Fetch contacts (for birthdays)
  const contacts = await db.all("SELECT id, name, birthday FROM contacts WHERE birthday IS NOT NULL AND birthday != ''");
  
  // 3. Fetch contact important dates
  const contactDates = await db.all(`
    SELECT cid.id, cid.contact_id, cid.name, cid.date, c.name as contact_name 
    FROM contact_important_dates cid
    JOIN contacts c ON cid.contact_id = c.id
    WHERE cid.date IS NOT NULL AND cid.date != ''
  `);
  
  // 4. Fetch user important dates
  const userDates = await db.all("SELECT * FROM user_important_dates WHERE user_id = ? AND date IS NOT NULL AND date != ''", [userId]);
  
  const today = new Date();
  const currentYear = today.getFullYear();
  const todayStr = today.toISOString().split('T')[0];
  
  const unifiedEvents = [];
  
  // Process standard calendar events
  calendarEvents.forEach(e => {
    if (e.start_time) {
      unifiedEvents.push({
        id: `calendar-${e.id}`,
        title: e.title,
        start_time: e.start_time,
        end_time: e.end_time || e.start_time,
        all_day: e.all_day || 0,
        location: e.location || '',
        description: e.description || '',
        calendar_type: e.event_type === 'holiday' ? 'holiday' : 'event'
      });
    }
  });
  
  // Process birthdays
  contacts.forEach(c => {
    const parts = c.birthday.split('-');
    if (parts.length === 3) {
      const birthYear = parseInt(parts[0], 10);
      const birthMonth = parts[1];
      const birthDay = parts[2];
      
      // Project to current year and next year
      [currentYear, currentYear + 1].forEach(year => {
        const projectedDate = `${year}-${birthMonth}-${birthDay}`;
        const age = year - birthYear;
        const titleSuffix = age > 0 ? ` (${age} Birthday)` : ' Birthday';
        
        unifiedEvents.push({
          id: `contact-birthday-${c.id}-${year}`,
          title: `🎂 ${c.name}${titleSuffix}`,
          start_time: `${projectedDate}T00:00:00`,
          end_time: `${projectedDate}T23:59:59`,
          all_day: 1,
          location: '',
          description: `${c.name}'s Birthday. Born ${c.birthday}.`,
          calendar_type: 'contact_event'
        });
      });
    }
  });
  
  // Process contact important dates
  contactDates.forEach(d => {
    const parts = d.date.split('-');
    if (parts.length === 3) {
      const startYear = parseInt(parts[0], 10);
      const startMonth = parts[1];
      const startDay = parts[2];
      
      [currentYear, currentYear + 1].forEach(year => {
        const projectedDate = `${year}-${startMonth}-${startDay}`;
        const years = year - startYear;
        const titleSuffix = years > 0 ? ` (${years} Years)` : '';
        
        unifiedEvents.push({
          id: `contact-date-${d.id}-${year}`,
          title: `✨ ${d.contact_name}'s ${d.name}${titleSuffix}`,
          start_time: `${projectedDate}T00:00:00`,
          end_time: `${projectedDate}T23:59:59`,
          all_day: 1,
          location: '',
          description: `${d.contact_name}'s ${d.name}. Date: ${d.date}.`,
          calendar_type: 'contact_event'
        });
      });
    }
  });
  
  // Process user important dates
  userDates.forEach(d => {
    const parts = d.date.split('-');
    if (parts.length === 3) {
      const startYear = parseInt(parts[0], 10);
      const startMonth = parts[1];
      const startDay = parts[2];
      
      [currentYear, currentYear + 1].forEach(year => {
        const projectedDate = `${year}-${startMonth}-${startDay}`;
        const years = year - startYear;
        const titleSuffix = years > 0 ? ` (${years} Years)` : '';
        
        unifiedEvents.push({
          id: `user-date-${d.id}-${year}`,
          title: `✨ ${d.name}${titleSuffix}`,
          start_time: `${projectedDate}T00:00:00`,
          end_time: `${projectedDate}T23:59:59`,
          all_day: 1,
          location: '',
          description: `${d.name}. Date: ${d.date}.`,
          calendar_type: 'user_event'
        });
      });
    }
  });
  
  // Filter to only future events (start_time or end_time >= today) and sort ASC
  return unifiedEvents
    .filter(e => {
      const eventDay = e.start_time.split('T')[0];
      return eventDay >= todayStr;
    })
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
}

async function getCalendarFullData(userId) {
  const db = await getDb();
  const settings = await getSettings();
  
  const user = userId ? await getUserById(userId) : null;
  const userTz = user?.timezone || 'America/New_York';
  const todayStr = getTzTodayStr(userTz);

  // 1. Calendar Events
  const calendarEvents = await db.all("SELECT * FROM calendar_events ORDER BY start_time ASC");

  // 2. FocusFlow Tasks (with due_date)
  const tasksRaw = await getAllTasks(userId, {}, todayStr);
  const tasks = (tasksRaw || []).filter(t => t.due_date);

  // 3. Recurring Bills
  const billsRaw = await db.all("SELECT * FROM recurring_bills WHERE active = 1 ORDER BY next_billing_date ASC");
  const bills = [];
  for (let bill of billsRaw) {
    let newDate = bill.next_billing_date;
    if (newDate && newDate < todayStr) {
      while (newDate < todayStr) {
        newDate = getNextBillingDate(newDate, bill.billing_cycle);
      }
      await db.run("UPDATE recurring_bills SET next_billing_date = ? WHERE id = ?", [newDate, bill.id]);
    }
    bills.push({
      ...bill,
      due_date: newDate || bill.next_billing_date,
      calendar_type: 'bill'
    });
  }

  // 4. Subscriptions
  const subsRaw = await db.all("SELECT * FROM subscriptions WHERE active = 1 ORDER BY next_billing_date ASC");
  const subscriptions = [];
  for (let sub of subsRaw) {
    let newDate = sub.next_billing_date;
    if (newDate && newDate < todayStr) {
      while (newDate < todayStr) {
        newDate = getNextBillingDate(newDate, sub.billing_cycle);
      }
      await db.run("UPDATE subscriptions SET next_billing_date = ? WHERE id = ?", [newDate, sub.id]);
    }
    subscriptions.push({
      ...sub,
      next_billing_date: newDate || sub.next_billing_date,
      due_date: newDate || sub.next_billing_date,
      calendar_type: 'subscription'
    });
  }

  // 5. Contacts (Birthdays & Important dates)
  const contacts = await db.all("SELECT id, name, birthday FROM contacts");
  const contactImportantDates = await db.all(`
    SELECT cid.id, cid.contact_id, cid.name, cid.date, c.name as contact_name 
    FROM contact_important_dates cid
    JOIN contacts c ON cid.contact_id = c.id
    WHERE cid.date IS NOT NULL AND cid.date != ''
  `);
  const userImportantDates = userId ? await db.all("SELECT * FROM user_important_dates WHERE user_id = ? AND date IS NOT NULL AND date != ''", [userId]) : [];

  const colors = {
    event: settings.calendar_event_color || '#3b82f6',
    holiday: settings.calendar_holiday_color || '#f97316',
    task: settings.calendar_task_color || '#10b981',
    bill: settings.calendar_bill_color || '#ef4444',
    subscription: settings.calendar_sub_color || '#8b5cf6',
    contact_event: settings.calendar_contact_event_color || '#ec4899'
  };

  return {
    todayStr,
    timezone: userTz,
    events: calendarEvents,
    tasks,
    bills,
    subscriptions,
    contacts,
    contactImportantDates,
    userImportantDates,
    colors
  };
}

app.get('/api/calendar/overview-data', authenticate, async (req, res) => {
  try {
    const data = await getCalendarFullData(req.user.id);
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/calendar/events/upcoming', authenticate, async (req, res) => {
  try {
    const list = await getUnifiedUpcomingEventsList(req.user.id);
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


app.post('/api/calendar/events', authenticate, async (req, res) => {
  try {
    const { title, description, start_time, end_time, location, event_type, all_day } = req.body;
    if (!title || !start_time || !end_time) {
      return res.status(400).json({ error: 'Title, start time, and end time are required' });
    }
    const db = await getDb();
    const result = await db.run(
      "INSERT INTO calendar_events (title, description, start_time, end_time, location, event_type, all_day) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [title, description || '', start_time, end_time, location || '', event_type || 'event', all_day ? 1 : 0]
    );
    res.status(201).json({ id: result.lastID, title, description, start_time, end_time, location, event_type: event_type || 'event', all_day: all_day ? 1 : 0 });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/calendar/events/:id', authenticate, async (req, res) => {
  try {
    const { title, description, start_time, end_time, location, event_type, all_day } = req.body;
    const db = await getDb();
    const event = await db.get("SELECT * FROM calendar_events WHERE id = ?", [req.params.id]);
    if (!event) return res.status(404).json({ error: 'Event not found' });
    
    await db.run(
      "UPDATE calendar_events SET title = ?, description = ?, start_time = ?, end_time = ?, location = ?, event_type = ?, all_day = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [
        title !== undefined ? title : event.title,
        description !== undefined ? description : event.description,
        start_time !== undefined ? start_time : event.start_time,
        end_time !== undefined ? end_time : event.end_time,
        location !== undefined ? location : event.location,
        event_type !== undefined ? event_type : (event.event_type || 'event'),
        all_day !== undefined ? (all_day ? 1 : 0) : (event.all_day || 0),
        req.params.id
      ]
    );
    res.json({ message: 'Event updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/calendar/events/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const event = await db.get("SELECT * FROM calendar_events WHERE id = ?", [req.params.id]);
    if (!event) return res.status(404).json({ error: 'Event not found' });
    
    await db.run("DELETE FROM calendar_events WHERE id = ?", [req.params.id]);
    
    if (event.m365_event_id) {
      const token = await getValidM365Token(req.user.id);
      if (token) {
        await fetch(`https://graph.microsoft.com/v1.0/me/events/${event.m365_event_id}`, {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${token}` }
        });
      }
    }
    
    res.json({ message: 'Event deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// --- SUBSCRIPTIONS API ---

app.get('/api/subscriptions', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const subs = await db.all("SELECT * FROM subscriptions ORDER BY next_billing_date ASC");
    const userTz = req.user?.timezone || 'America/New_York';
    const todayStr = getTzTodayStr(userTz);

    // Auto-update past active subscriptions
    for (let sub of subs) {
      if (sub.next_billing_date < todayStr && sub.active === 1) {
        let newDate = sub.next_billing_date;
        while (newDate < todayStr) {
          newDate = getNextBillingDate(newDate, sub.billing_cycle);
        }
        await db.run("UPDATE subscriptions SET next_billing_date = ? WHERE id = ?", [newDate, sub.id]);
        sub.next_billing_date = newDate;
      }
    }

    const mappedSubs = subs.map(sub => ({
      ...sub,
      due_in_days: getDaysRemaining(sub.next_billing_date, userTz)
    }));
    res.json(mappedSubs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/subscriptions', authenticate, async (req, res) => {
  try {
    const { name, amount, billing_cycle, next_billing_date, category, active, payment_method } = req.body;
    if (!name || amount === undefined || !next_billing_date) {
      return res.status(400).json({ error: 'Name, amount, and next billing date are required' });
    }
    const db = await getDb();
    const result = await db.run(
      "INSERT INTO subscriptions (name, amount, billing_cycle, next_billing_date, category, active, payment_method) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [name, amount, billing_cycle || 'monthly', next_billing_date, category || 'Entertainment', active !== undefined ? active : 1, payment_method || '']
    );
    res.status(201).json({ id: result.lastID, name, amount, billing_cycle, next_billing_date, category, active, payment_method });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/subscriptions/:id', authenticate, async (req, res) => {
  try {
    const { name, amount, billing_cycle, next_billing_date, category, active, payment_method } = req.body;
    const db = await getDb();
    const sub = await db.get("SELECT * FROM subscriptions WHERE id = ?", [req.params.id]);
    if (!sub) return res.status(404).json({ error: 'Subscription not found' });
    
    await db.run(
      "UPDATE subscriptions SET name = ?, amount = ?, billing_cycle = ?, next_billing_date = ?, category = ?, active = ?, payment_method = ? WHERE id = ?",
      [
        name !== undefined ? name : sub.name,
        amount !== undefined ? amount : sub.amount,
        billing_cycle !== undefined ? billing_cycle : sub.billing_cycle,
        next_billing_date !== undefined ? next_billing_date : sub.next_billing_date,
        category !== undefined ? category : sub.category,
        active !== undefined ? active : sub.active,
        payment_method !== undefined ? payment_method : sub.payment_method,
        req.params.id
      ]
    );
    res.json({ message: 'Subscription updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/subscriptions/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    await db.run("DELETE FROM subscriptions WHERE id = ?", [req.params.id]);
    res.json({ message: 'Subscription deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
// --- CONTACTS API ---

// GET all contacts
app.get('/api/contacts', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    
    // Auto sync all users as contacts
    const users = await db.all('SELECT * FROM users');
    for (const u of users) {
      await syncUserAsContact(u);
    }
    
    const contacts = await db.all(`
      SELECT c.*, 
             (SELECT COUNT(*) FROM game_play_history h WHERE h.winner = c.name) as game_wins 
      FROM contacts c 
      ORDER BY c.name ASC
    `);

    const allDates = await db.all('SELECT * FROM contact_important_dates');
    for (const c of contacts) {
      c.important_dates = allDates.filter(d => d.contact_id === c.id);
    }

    res.json(contacts);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET single contact
app.get('/api/contacts/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const contact = await db.get(`
      SELECT c.*, 
             (SELECT COUNT(*) FROM game_play_history h WHERE h.winner = c.name) as game_wins 
      FROM contacts c 
      WHERE c.id = ?
    `, [req.params.id]);
    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    contact.important_dates = await db.all('SELECT * FROM contact_important_dates WHERE contact_id = ?', [contact.id]);
    res.json(contact);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST contact important date
app.post('/api/contacts/:contactId/important-dates', authenticate, async (req, res) => {
  try {
    const { contactId } = req.params;
    const { name, date } = req.body;
    if (!name || !date) {
      return res.status(400).json({ error: 'Name and Date are required' });
    }
    const db = await getDb();
    const result = await db.run(
      'INSERT INTO contact_important_dates (contact_id, name, date) VALUES (?, ?, ?)',
      [parseInt(contactId, 10), name, date]
    );
    const newDate = await db.get('SELECT * FROM contact_important_dates WHERE id = ?', [result.lastID]);
    res.status(201).json(newDate);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT contact important date
app.put('/api/contacts/important-dates/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, date } = req.body;
    if (!name || !date) {
      return res.status(400).json({ error: 'Name and Date are required' });
    }
    const db = await getDb();
    const existing = await db.get('SELECT * FROM contact_important_dates WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Important date not found' });
    }
    await db.run('UPDATE contact_important_dates SET name = ?, date = ? WHERE id = ?', [name, date, id]);
    const updated = await db.get('SELECT * FROM contact_important_dates WHERE id = ?', [id]);
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE contact important date
app.delete('/api/contacts/important-dates/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const db = await getDb();
    await db.run('DELETE FROM contact_important_dates WHERE id = ?', [id]);
    res.json({ message: 'Important date deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST a new contact
app.post('/api/contacts', authenticate, async (req, res) => {
  const { name, phone, email, birthday, relationship, notes, address, is_emergency, isEmergency, is_pinned, isPinned, important_dates } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Name is required' });
  }
  try {
    const db = await getDb();
    const emergencyVal = (is_emergency ?? isEmergency) ? 1 : 0;
    const pinnedVal = (is_pinned ?? isPinned) ? 1 : 0;
    const result = await db.run(
      'INSERT INTO contacts (name, phone, email, birthday, relationship, notes, address, is_emergency, is_pinned) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [name, phone || null, email || null, birthday || null, relationship || 'Family', notes || null, address || null, emergencyVal, pinnedVal]
    );
    if (Array.isArray(important_dates)) {
      for (const d of important_dates) {
        if (d && d.name && d.date) {
          await db.run('INSERT INTO contact_important_dates (contact_id, name, date) VALUES (?, ?, ?)', [result.lastID, d.name, d.date]);
        }
      }
    }
    const newContact = await db.get('SELECT * FROM contacts WHERE id = ?', [result.lastID]);
    newContact.important_dates = await db.all('SELECT * FROM contact_important_dates WHERE contact_id = ?', [result.lastID]);
    return res.status(201).json(newContact);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.post('/api/contacts_legacy', authenticate, async (req, res) => {
  const { name, phone, email, birthday, relationship, notes } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Name is required' });
  }
  try {
    const db = await getDb();
    const result = await db.run(
      'INSERT INTO contacts (name, phone, email, birthday, relationship, notes) VALUES (?, ?, ?, ?, ?, ?)',
      [name, phone, email, birthday, relationship, notes]
    );
    const newContact = await db.get('SELECT * FROM contacts WHERE id = ?', [result.lastID]);
    res.status(201).json(newContact);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT (update) a contact
app.put('/api/contacts/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  const { name, phone, email, birthday, relationship, notes, address, is_emergency, isEmergency, is_pinned, isPinned } = req.body;
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM contacts WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Contact not found' });
    }
    const finalName = name !== undefined ? name : existing.name;
    if (!finalName) {
      return res.status(400).json({ error: 'Name is required' });
    }
    const emergencyVal = (is_emergency !== undefined || isEmergency !== undefined)
      ? ((is_emergency ?? isEmergency) ? 1 : 0)
      : (existing.is_emergency || 0);
    const pinnedVal = (is_pinned !== undefined || isPinned !== undefined)
      ? ((is_pinned ?? isPinned) ? 1 : 0)
      : (existing.is_pinned || 0);
    await db.run(
      'UPDATE contacts SET name = ?, phone = ?, email = ?, birthday = ?, relationship = ?, notes = ?, address = ?, is_emergency = ?, is_pinned = ? WHERE id = ?',
      [
        finalName,
        phone !== undefined ? phone : existing.phone,
        email !== undefined ? email : existing.email,
        birthday !== undefined ? birthday : existing.birthday,
        relationship !== undefined ? relationship : existing.relationship,
        notes !== undefined ? notes : existing.notes,
        address !== undefined ? address : existing.address,
        emergencyVal,
        pinnedVal,
        id
      ]
    );
    const updatedContact = await db.get('SELECT * FROM contacts WHERE id = ?', [id]);
    updatedContact.important_dates = await db.all('SELECT * FROM contact_important_dates WHERE contact_id = ?', [id]);
    return res.json(updatedContact);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.put('/api/contacts_legacy/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  const { name, phone, email, birthday, relationship, notes } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Name is required' });
  }
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM contacts WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Contact not found' });
    }
    await db.run(
      'UPDATE contacts SET name = ?, phone = ?, email = ?, birthday = ?, relationship = ?, notes = ? WHERE id = ?',
      [name, phone, email, birthday, relationship, notes, id]
    );
    const updatedContact = await db.get('SELECT * FROM contacts WHERE id = ?', [id]);
    res.json(updatedContact);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE a contact
app.delete('/api/contacts/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM contacts WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Contact not found' });
    }
    await db.run('DELETE FROM contacts WHERE id = ?', [id]);
    res.json({ message: 'Contact deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// --- HEALTH LOGS API ---

// GET all health logs for current user
app.get('/api/health-logs', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const logs = await db.all(`
      SELECT h.*, COALESCE(h.member_name, u.display_name, u.username) as user_name
      FROM health_logs h
      LEFT JOIN users u ON h.user_id = u.id
      ORDER BY h.log_date DESC, h.id DESC
    `);
    return res.json(logs);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.get('/api/health-logs_legacy', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const logs = await db.all('SELECT * FROM health_logs WHERE user_id = ? ORDER BY log_date DESC', [req.user.id]);
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET health log for specific date
app.get('/api/health-logs/:date', authenticate, async (req, res) => {
  const { date } = req.params;
  try {
    const db = await getDb();
    const log = await db.get('SELECT * FROM health_logs WHERE user_id = ? AND log_date = ?', [req.user.id, date]);
    res.json(log || null);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST or update health log for a date
app.post('/api/health-logs', authenticate, async (req, res) => {
  const { log_date, steps, water_ml, sleep_hours, mood, weight, notes, type, record_type, title, detail, frequency, memberName, member_name } = req.body;
  try {
    const db = await getDb();
    const today = new Date().toISOString().split('T')[0];
    const effectiveDate = log_date || today;
    const isGeneralRecord = Boolean(title || detail || type || record_type);

    if (isGeneralRecord) {
      const result = await db.run(
        `INSERT INTO health_logs (user_id, log_date, notes, record_type, title, detail, frequency, member_name, mood)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          req.user.id,
          effectiveDate,
          notes || detail || null,
          record_type || type || 'condition',
          title || 'Health Record',
          detail || notes || '',
          frequency || effectiveDate,
          member_name || memberName || req.user.display_name || req.user.username,
          mood || null
        ]
      );
      const created = await db.get('SELECT * FROM health_logs WHERE id = ?', [result.lastID]);
      return res.status(201).json(created);
    }

    const existing = await db.get('SELECT * FROM health_logs WHERE user_id = ? AND log_date = ? AND title IS NULL', [req.user.id, effectiveDate]);
    if (existing) {
      await db.run(
        'UPDATE health_logs SET steps = ?, water_ml = ?, sleep_hours = ?, mood = ?, weight = ?, notes = ? WHERE id = ?',
        [steps, water_ml, sleep_hours, mood, weight, notes, existing.id]
      );
      const updated = await db.get('SELECT * FROM health_logs WHERE id = ?', [existing.id]);
      return res.json(updated);
    } else {
      const result = await db.run(
        'INSERT INTO health_logs (user_id, log_date, steps, water_ml, sleep_hours, mood, weight, notes, member_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [req.user.id, effectiveDate, steps, water_ml, sleep_hours, mood, weight, notes, req.user.display_name || req.user.username]
      );
      const created = await db.get('SELECT * FROM health_logs WHERE id = ?', [result.lastID]);
      return res.json(created);
    }
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.post('/api/health-logs_legacy', authenticate, async (req, res) => {
  const { log_date, steps, water_ml, sleep_hours, mood, weight, notes } = req.body;
  if (!log_date) {
    return res.status(400).json({ error: 'log_date is required' });
  }
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM health_logs WHERE user_id = ? AND log_date = ?', [req.user.id, log_date]);
    if (existing) {
      await db.run(
        'UPDATE health_logs SET steps = ?, water_ml = ?, sleep_hours = ?, mood = ?, weight = ?, notes = ? WHERE user_id = ? AND log_date = ?',
        [steps, water_ml, sleep_hours, mood, weight, notes, req.user.id, log_date]
      );
    } else {
      await db.run(
        'INSERT INTO health_logs (user_id, log_date, steps, water_ml, sleep_hours, mood, weight, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [req.user.id, log_date, steps, water_ml, sleep_hours, mood, weight, notes]
      );
    }
    const updated = await db.get('SELECT * FROM health_logs WHERE user_id = ? AND log_date = ?', [req.user.id, log_date]);
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT (update) health log by id
app.put('/api/health-logs/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  const { log_date, steps, water_ml, sleep_hours, mood, weight, notes } = req.body;
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM health_logs WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Health log not found' });
    }
    await db.run(
      'UPDATE health_logs SET log_date = ?, steps = ?, water_ml = ?, sleep_hours = ?, mood = ?, weight = ?, notes = ? WHERE id = ? AND user_id = ?',
      [
        log_date !== undefined ? log_date : existing.log_date,
        steps !== undefined ? steps : existing.steps,
        water_ml !== undefined ? water_ml : existing.water_ml,
        sleep_hours !== undefined ? sleep_hours : existing.sleep_hours,
        mood !== undefined ? mood : existing.mood,
        weight !== undefined ? weight : existing.weight,
        notes !== undefined ? notes : existing.notes,
        id,
        req.user.id
      ]
    );
    const updated = await db.get('SELECT * FROM health_logs WHERE id = ? AND user_id = ?', [id, req.user.id]);
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE health log by id
app.delete('/api/health-logs/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM health_logs WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Health log not found' });
    }
    await db.run('DELETE FROM health_logs WHERE id = ?', [id]);
    return res.json({ message: 'Health log deleted successfully' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.delete('/api/health-logs_legacy/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM health_logs WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Health log not found' });
    }
    await db.run('DELETE FROM health_logs WHERE id = ? AND user_id = ?', [id, req.user.id]);
    res.json({ message: 'Health log deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});// --- MEDICATIONS API ---

// GET all medications for current user
app.get('/api/medications', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const meds = await db.all('SELECT * FROM medications WHERE user_id = ? ORDER BY name ASC', [req.user.id]);
    res.json(meds);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET single medication
app.get('/api/medications/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const med = await db.get('SELECT * FROM medications WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    if (!med) return res.status(404).json({ error: 'Medication not found' });
    res.json(med);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST a new medication
app.post('/api/medications', authenticate, async (req, res) => {
  const { name, dosage, frequency, time_of_day, notes } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Medication name is required' });
  }
  try {
    const db = await getDb();
    const result = await db.run(
      'INSERT INTO medications (user_id, name, dosage, frequency, time_of_day, notes) VALUES (?, ?, ?, ?, ?, ?)',
      [req.user.id, name, dosage, frequency, time_of_day, notes]
    );
    const newMed = await db.get('SELECT * FROM medications WHERE id = ?', [result.lastID]);
    res.status(201).json(newMed);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT (update) a medication
app.put('/api/medications/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  const { name, dosage, frequency, time_of_day, notes } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Medication name is required' });
  }
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM medications WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Medication not found' });
    }
    await db.run(
      'UPDATE medications SET name = ?, dosage = ?, frequency = ?, time_of_day = ?, notes = ? WHERE id = ? AND user_id = ?',
      [name, dosage, frequency, time_of_day, notes, id, req.user.id]
    );
    const updatedMed = await db.get('SELECT * FROM medications WHERE id = ?', [id]);
    res.json(updatedMed);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE a medication
app.delete('/api/medications/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM medications WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Medication not found' });
    }
    await db.run('DELETE FROM medications WHERE id = ? AND user_id = ?', [id, req.user.id]);
    res.json({ message: 'Medication deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// --- DOCTOR APPOINTMENTS API ---

// GET all doctor appointments for current user
app.get('/api/appointments', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const appts = await db.all('SELECT * FROM doctor_appointments WHERE user_id = ? ORDER BY appointment_date ASC', [req.user.id]);
    res.json(appts);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET single doctor appointment
app.get('/api/appointments/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const appt = await db.get('SELECT * FROM doctor_appointments WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
    if (!appt) return res.status(404).json({ error: 'Appointment not found' });
    res.json(appt);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST a new doctor appointment
app.post('/api/appointments', authenticate, async (req, res) => {
  const { provider, specialty, appointment_date, appointment_time, notes } = req.body;
  if (!provider || !appointment_date) {
    return res.status(400).json({ error: 'Provider and appointment date are required' });
  }
  try {
    const db = await getDb();
    const result = await db.run(
      'INSERT INTO doctor_appointments (user_id, provider, specialty, appointment_date, appointment_time, notes) VALUES (?, ?, ?, ?, ?, ?)',
      [req.user.id, provider, specialty, appointment_date, appointment_time, notes]
    );
    const newAppt = await db.get('SELECT * FROM doctor_appointments WHERE id = ?', [result.lastID]);
    res.status(201).json(newAppt);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT (update) a doctor appointment
app.put('/api/appointments/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  const { provider, specialty, appointment_date, appointment_time, notes } = req.body;
  if (!provider || !appointment_date) {
    return res.status(400).json({ error: 'Provider and appointment date are required' });
  }
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM doctor_appointments WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Appointment not found' });
    }
    await db.run(
      'UPDATE doctor_appointments SET provider = ?, specialty = ?, appointment_date = ?, appointment_time = ?, notes = ? WHERE id = ? AND user_id = ?',
      [provider, specialty, appointment_date, appointment_time, notes, id, req.user.id]
    );
    const updatedAppt = await db.get('SELECT * FROM doctor_appointments WHERE id = ?', [id]);
    res.json(updatedAppt);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE a doctor appointment
app.delete('/api/appointments/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM doctor_appointments WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Appointment not found' });
    }
    await db.run('DELETE FROM doctor_appointments WHERE id = ? AND user_id = ?', [id, req.user.id]);
    res.json({ message: 'Appointment deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});// --- PETS API ---

// GET all pets
app.get('/api/pets', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const pets = await db.all('SELECT * FROM pets ORDER BY name ASC');
    res.json(pets);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET single pet
app.get('/api/pets/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const pet = await db.get('SELECT * FROM pets WHERE id = ?', [req.params.id]);
    if (!pet) return res.status(404).json({ error: 'Pet not found' });
    res.json(pet);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST a new pet
app.post('/api/pets', authenticate, upload.single('picture'), async (req, res) => {
  try {
    let petData = req.body;
    if (req.body && req.body.pet) {
      try {
        petData = typeof req.body.pet === 'string' ? JSON.parse(req.body.pet) : req.body.pet;
      } catch (e) {}
    }
    const { name, type, species, breed, birthdate, birthDate, weight, notes, vet_contact, vetContact, vet_phone, microchip_number, microchipNumber } = petData || {};
    if (!name) {
      return res.status(400).json({ error: 'Pet name is required' });
    }
    const picture_url = req.file ? `/uploads/${req.file.filename}` : (petData?.picture_url || null);
    const vetVal = vet_contact || vetContact || vet_phone || '';
    const chipVal = microchip_number || microchipNumber || '';
    const db = await getDb();
    const result = await db.run(
      'INSERT INTO pets (name, type, breed, birthdate, weight, picture_url, notes, vet_contact, microchip_number) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [name, type || species || 'Other', breed || '', birthdate || birthDate || '', weight ? Number(weight) : null, picture_url, notes || '', vetVal, chipVal]
    );
    const newPet = await db.get('SELECT * FROM pets WHERE id = ?', [result.lastID]);
    return res.status(201).json(newPet);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.post('/api/pets_legacy', authenticate, upload.single('picture'), async (req, res) => {
  try {
    let petData = req.body;
    if (req.body && req.body.pet) {
      try {
        petData = typeof req.body.pet === 'string' ? JSON.parse(req.body.pet) : req.body.pet;
      } catch (e) {}
    }
    const { name, type, breed, birthdate, weight, notes } = petData || {};
    if (!name) {
      return res.status(400).json({ error: 'Pet name is required' });
    }
    const picture_url = req.file ? `/uploads/${req.file.filename}` : (petData?.picture_url || null);
    
    const db = await getDb();
    const result = await db.run(
      'INSERT INTO pets (name, type, breed, birthdate, weight, picture_url, notes) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [name, type || 'Other', breed || '', birthdate || '', weight ? Number(weight) : null, picture_url, notes || '']
    );
    const newPet = await db.get('SELECT * FROM pets WHERE id = ?', [result.lastID]);
    res.status(201).json(newPet);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT (update) a pet
app.put('/api/pets/:id', authenticate, upload.single('picture'), async (req, res) => {
  const { id } = req.params;
  try {
    let petData = req.body;
    if (req.body && req.body.pet) {
      try {
        petData = typeof req.body.pet === 'string' ? JSON.parse(req.body.pet) : req.body.pet;
      } catch (e) {}
    }
    const { name, type, species, breed, birthdate, birthDate, weight, notes, keepExistingPicture, vet_contact, vetContact, vet_phone, microchip_number, microchipNumber } = petData || {};
    const db = await getDb();
    const existing = await db.get('SELECT * FROM pets WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Pet not found' });
    }
    const finalName = name !== undefined ? name : existing.name;
    if (!finalName) {
      return res.status(400).json({ error: 'Pet name is required' });
    }
    let picture_url = existing.picture_url;
    if (req.file) {
      picture_url = `/uploads/${req.file.filename}`;
    } else if (keepExistingPicture === false) {
      picture_url = null;
    } else if (petData && petData.picture_url !== undefined) {
      picture_url = petData.picture_url;
    }
    const vetVal = (vet_contact ?? vetContact ?? vet_phone) !== undefined ? (vet_contact ?? vetContact ?? vet_phone) : existing.vet_contact;
    const chipVal = (microchip_number ?? microchipNumber) !== undefined ? (microchip_number ?? microchipNumber) : existing.microchip_number;
    await db.run(
      'UPDATE pets SET name = ?, type = ?, breed = ?, birthdate = ?, weight = ?, picture_url = ?, notes = ?, vet_contact = ?, microchip_number = ? WHERE id = ?',
      [
        finalName,
        (type ?? species) !== undefined ? (type ?? species) : existing.type,
        breed !== undefined ? breed : existing.breed,
        (birthdate ?? birthDate) !== undefined ? (birthdate ?? birthDate) : existing.birthdate,
        weight !== undefined ? (weight ? Number(weight) : null) : existing.weight,
        picture_url,
        notes !== undefined ? notes : existing.notes,
        vetVal || '',
        chipVal || '',
        id
      ]
    );
    const updatedPet = await db.get('SELECT * FROM pets WHERE id = ?', [id]);
    return res.json(updatedPet);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.put('/api/pets_legacy/:id', authenticate, upload.single('picture'), async (req, res) => {
  const { id } = req.params;
  try {
    let petData = req.body;
    if (req.body && req.body.pet) {
      try {
        petData = typeof req.body.pet === 'string' ? JSON.parse(req.body.pet) : req.body.pet;
      } catch (e) {}
    }
    const { name, type, breed, birthdate, weight, notes, keepExistingPicture } = petData || {};
    if (!name) {
      return res.status(400).json({ error: 'Pet name is required' });
    }
    
    const db = await getDb();
    const existing = await db.get('SELECT * FROM pets WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Pet not found' });
    }
    
    let picture_url = existing.picture_url;
    if (req.file) {
      picture_url = `/uploads/${req.file.filename}`;
    } else if (keepExistingPicture === false) {
      picture_url = null;
    } else if (petData && petData.picture_url !== undefined) {
      picture_url = petData.picture_url;
    }
    
    await db.run(
      'UPDATE pets SET name = ?, type = ?, breed = ?, birthdate = ?, weight = ?, picture_url = ?, notes = ? WHERE id = ?',
      [
        name !== undefined ? name : existing.name,
        type !== undefined ? type : existing.type,
        breed !== undefined ? breed : existing.breed,
        birthdate !== undefined ? birthdate : existing.birthdate,
        weight !== undefined ? (weight ? Number(weight) : null) : existing.weight,
        picture_url,
        notes !== undefined ? notes : existing.notes,
        id
      ]
    );
    const updatedPet = await db.get('SELECT * FROM pets WHERE id = ?', [id]);
    res.json(updatedPet);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE a pet
app.delete('/api/pets/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM pets WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Pet not found' });
    }
    await db.run('DELETE FROM pets WHERE id = ?', [id]);
    res.json({ message: 'Pet deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- VET VISITS API ---

// GET all vet visits for a pet
app.get('/api/pets/:petId/vet-visits', authenticate, async (req, res) => {
  const { petId } = req.params;
  try {
    const db = await getDb();
    const visits = await db.all('SELECT * FROM pet_vet_visits WHERE pet_id = ? ORDER BY visit_date DESC', [petId]);
    res.json(visits);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST a new vet visit
app.post('/api/pets/:petId/vet-visits', authenticate, async (req, res) => {
  const { petId } = req.params;
  const { visit_date, provider, reason, weight_logged, notes } = req.body;
  if (!visit_date) {
    return res.status(400).json({ error: 'Visit date is required' });
  }
  try {
    const db = await getDb();
    const result = await db.run(
      'INSERT INTO pet_vet_visits (pet_id, visit_date, provider, reason, weight_logged, notes) VALUES (?, ?, ?, ?, ?, ?)',
      [petId, visit_date, provider, reason, weight_logged ? Number(weight_logged) : null, notes]
    );
    
    if (weight_logged) {
      await db.run('UPDATE pets SET weight = ? WHERE id = ?', [Number(weight_logged), petId]);
    }
    
    const newVisit = await db.get('SELECT * FROM pet_vet_visits WHERE id = ?', [result.lastID]);
    res.status(201).json(newVisit);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT (update) a vet visit
app.put('/api/pets/vet-visits/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  const { visit_date, provider, reason, weight_logged, notes } = req.body;
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM pet_vet_visits WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Vet visit not found' });
    
    await db.run(
      'UPDATE pet_vet_visits SET visit_date = ?, provider = ?, reason = ?, weight_logged = ?, notes = ? WHERE id = ?',
      [
        visit_date !== undefined ? visit_date : existing.visit_date,
        provider !== undefined ? provider : existing.provider,
        reason !== undefined ? reason : existing.reason,
        weight_logged !== undefined ? (weight_logged ? Number(weight_logged) : null) : existing.weight_logged,
        notes !== undefined ? notes : existing.notes,
        id
      ]
    );
    if (weight_logged) {
      await db.run('UPDATE pets SET weight = ? WHERE id = ?', [Number(weight_logged), existing.pet_id]);
    }
    const updated = await db.get('SELECT * FROM pet_vet_visits WHERE id = ?', [id]);
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE a vet visit
app.delete('/api/pets/vet-visits/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  try {
    const db = await getDb();
    await db.run('DELETE FROM pet_vet_visits WHERE id = ?', [id]);
    res.json({ message: 'Vet visit deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- PET MEDICATIONS API ---

// GET all medications for a pet
app.get('/api/pets/:petId/medications', authenticate, async (req, res) => {
  const { petId } = req.params;
  try {
    const db = await getDb();
    const meds = await db.all(`
      SELECT m.*, MAX(l.given_at) as last_given 
      FROM pet_medications m 
      LEFT JOIN pet_medication_logs l ON m.id = l.medication_id 
      WHERE m.pet_id = ? 
      GROUP BY m.id 
      ORDER BY m.name ASC
    `, [petId]);
    res.json(meds);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST a new medication for a pet
app.post('/api/pets/:petId/medications', authenticate, async (req, res) => {
  const { petId } = req.params;
  const { name, dosage, frequency, instructions } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Medication name is required' });
  }
  try {
    const db = await getDb();
    const result = await db.run(
      'INSERT INTO pet_medications (pet_id, name, dosage, frequency, instructions) VALUES (?, ?, ?, ?, ?)',
      [petId, name, dosage, frequency, instructions]
    );
    const newMed = await db.get('SELECT * FROM pet_medications WHERE id = ?', [result.lastID]);
    res.status(201).json(newMed);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT (update) a pet medication
app.put('/api/pets/medications/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  const { name, dosage, frequency, instructions } = req.body;
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM pet_medications WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Pet medication not found' });
    
    await db.run(
      'UPDATE pet_medications SET name = ?, dosage = ?, frequency = ?, instructions = ? WHERE id = ?',
      [
        name !== undefined ? name : existing.name,
        dosage !== undefined ? dosage : existing.dosage,
        frequency !== undefined ? frequency : existing.frequency,
        instructions !== undefined ? instructions : existing.instructions,
        id
      ]
    );
    const updated = await db.get('SELECT * FROM pet_medications WHERE id = ?', [id]);
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE a pet medication
app.delete('/api/pets/medications/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  try {
    const db = await getDb();
    await db.run('DELETE FROM pet_medications WHERE id = ?', [id]);
    res.json({ message: 'Pet medication deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST log medication administration
app.post('/api/pets/medications/:medId/log', authenticate, async (req, res) => {
  const { medId } = req.params;
  const { given_at } = req.body;
  const timeVal = given_at || new Date().toISOString();
  try {
    const db = await getDb();
    await db.run('INSERT INTO pet_medication_logs (medication_id, given_at) VALUES (?, ?)', [medId, timeVal]);
    res.json({ message: 'Medication administration logged successfully', given_at: timeVal });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// --- RECURRING BILLS API ---

app.get('/api/bills', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const bills = await db.all("SELECT * FROM recurring_bills ORDER BY next_billing_date ASC");
    const userTz = req.user?.timezone || 'America/New_York';
    const todayStr = getTzTodayStr(userTz);

    // Auto-update past active recurring bills
    for (let bill of bills) {
      if (bill.next_billing_date < todayStr && bill.active === 1) {
        let newDate = bill.next_billing_date;
        while (newDate < todayStr) {
          newDate = getNextBillingDate(newDate, bill.billing_cycle);
        }
        await db.run("UPDATE recurring_bills SET next_billing_date = ? WHERE id = ?", [newDate, bill.id]);
        bill.next_billing_date = newDate;
      }
    }

    const mappedBills = bills.map(bill => ({
      ...bill,
      due_in_days: getDaysRemaining(bill.next_billing_date, userTz)
    }));
    res.json(mappedBills);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/bills', authenticate, async (req, res) => {
  try {
    const { name, amount, billing_cycle, next_billing_date, tag, active, payment_method } = req.body;
    if (!name || amount === undefined || !next_billing_date) {
      return res.status(400).json({ error: 'Name, amount, and next billing date are required' });
    }
    const db = await getDb();
    
    // Auto-save the custom tag in bill_tags if provided
    if (tag && tag.trim()) {
      await db.run("INSERT OR IGNORE INTO bill_tags (name) VALUES (?)", [tag.trim()]);
    }

    const result = await db.run(
      "INSERT INTO recurring_bills (name, amount, billing_cycle, next_billing_date, tag, active, payment_method) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [name, amount, billing_cycle || 'monthly', next_billing_date, tag || '', active !== undefined ? active : 1, payment_method || '']
    );
    res.status(201).json({ id: result.lastID, name, amount, billing_cycle, next_billing_date, tag, active, payment_method });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/bills/:id', authenticate, async (req, res) => {
  try {
    const { name, amount, billing_cycle, next_billing_date, tag, active, payment_method } = req.body;
    const db = await getDb();
    const bill = await db.get("SELECT * FROM recurring_bills WHERE id = ?", [req.params.id]);
    if (!bill) return res.status(404).json({ error: 'Recurring bill not found' });
    
    // Auto-save the custom tag in bill_tags if updated
    if (tag && tag.trim()) {
      await db.run("INSERT OR IGNORE INTO bill_tags (name) VALUES (?)", [tag.trim()]);
    }

    await db.run(
      "UPDATE recurring_bills SET name = ?, amount = ?, billing_cycle = ?, next_billing_date = ?, tag = ?, active = ?, payment_method = ? WHERE id = ?",
      [
        name !== undefined ? name : bill.name,
        amount !== undefined ? amount : bill.amount,
        billing_cycle !== undefined ? billing_cycle : bill.billing_cycle,
        next_billing_date !== undefined ? next_billing_date : bill.next_billing_date,
        tag !== undefined ? tag : bill.tag,
        active !== undefined ? active : bill.active,
        payment_method !== undefined ? payment_method : bill.payment_method,
        req.params.id
      ]
    );
    res.json({ message: 'Recurring bill updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/bills/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    await db.run("DELETE FROM recurring_bills WHERE id = ?", [req.params.id]);
    res.json({ message: 'Recurring bill deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/bills/tags', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const tags = await db.all("SELECT name FROM bill_tags ORDER BY name ASC");
    res.json(tags.map(t => t.name));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// ==========================================
// --- MONARCH MONEY INTEGRATION API ---
// ==========================================

const monarchPairingSessions = new Map();

// Periodic cleanup of old pairing sessions (>15 min)
setInterval(() => {
  const now = Date.now();
  for (const [pairId, session] of monarchPairingSessions.entries()) {
    if (now - session.createdAt > 15 * 60 * 1000) {
      monarchPairingSessions.delete(pairId);
    }
  }
}, 5 * 60 * 1000);

async function callMonarchGraphQL(query, variables = {}, tokenOverride = null) {
  let token = tokenOverride;
  if (!token) {
    const settings = await getSettings();
    token = settings.monarch_token;
  }
  if (!token || !token.trim()) {
    throw new Error('Monarch Money token is not configured.');
  }

  let rawToken = token.trim();
  // Strip quotes if any
  if ((rawToken.startsWith('"') && rawToken.endsWith('"')) || (rawToken.startsWith("'") && rawToken.endsWith("'"))) {
    rawToken = rawToken.slice(1, -1).trim();
  }
  // Strip leading "Token " or "Bearer " scheme prefix if captured or pasted by user
  rawToken = rawToken.replace(/^(Token|Bearer)\s+/i, '').trim();

  if (!rawToken) {
    throw new Error('Monarch Money token is empty.');
  }

  const endpoints = [
    'https://api.monarch.com/graphql',
    'https://api.monarchmoney.com/graphql'
  ];
  const authSchemes = ['Token', 'Bearer'];

  let lastError = null;

  for (const endpoint of endpoints) {
    for (const scheme of authSchemes) {
      try {
        const headers = {
          'Authorization': `${scheme} ${rawToken}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Client-Platform': 'web',
          'Origin': 'https://app.monarch.com',
          'Referer': 'https://app.monarch.com/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'
        };

        const response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({ query, variables })
        });

        if (response.ok) {
          const json = await response.json();
          if (json.errors && json.errors.length > 0) {
            const errStr = json.errors.map(e => e.message).join(', ');
            // If GraphQL returns authentication/credential errors, try alternative scheme/endpoint
            if (errStr.toLowerCase().includes('credential') || errStr.toLowerCase().includes('authenticat') || errStr.toLowerCase().includes('unauthorized') || errStr.toLowerCase().includes('permission')) {
              console.warn(`[Monarch GraphQL] ${scheme} on ${endpoint} returned auth error: ${errStr}. Trying next scheme/endpoint...`);
              lastError = new Error(errStr);
              continue;
            }
            console.warn(`[Monarch GraphQL] Query validation error: ${errStr}`);
            throw new Error(errStr);
          }
          return json.data;
        } else {
          const text = await response.text().catch(() => '');
          let errMsg = `Monarch API error (HTTP ${response.status}): ${text}`;
          try {
            const errJson = JSON.parse(text);
            if (errJson.errors && errJson.errors.length > 0) {
              errMsg = errJson.errors.map(e => e.message).join(', ');
            } else if (errJson.detail) {
              errMsg = errJson.detail;
            } else if (errJson.message) {
              errMsg = errJson.message;
            }
          } catch (_) {}
          
          console.warn(`[Monarch GraphQL] ${scheme} on ${endpoint} failed (HTTP ${response.status}): ${errMsg}`);
          lastError = new Error(errMsg);

          // If HTTP 400, it is a query syntax / schema validation error from Monarch's GraphQL engine
          if (response.status === 400) {
            throw new Error(errMsg);
          }

          if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 502) {
            continue;
          }
        }
      } catch (err) {
        if (err.message && (err.message.includes('Cannot query field') || err.message.includes('Unknown argument') || err.message.includes('Field') || err.message.includes('Variable') || err.message.includes('processing: None'))) {
          throw err;
        }
        lastError = err;
      }
    }
  }

  if (lastError) {
    throw lastError;
  }
  throw new Error('Monarch Money request failed on all endpoints.');
}

// 1. Initialize Pairing Session for Token Pass-Through
app.post('/api/monarch/pair-init', authenticate, requirePermission('settings_general', 'full'), (req, res) => {
  const pairId = 'monarch_pair_' + crypto.randomBytes(8).toString('hex');
  monarchPairingSessions.set(pairId, {
    createdAt: Date.now(),
    paired: false,
    token: null
  });
  res.json({ pairId });
});

// 2. Poll Pairing Session Status
app.get('/api/monarch/pairing-status/:pairId', authenticate, (req, res) => {
  const { pairId } = req.params;
  const session = monarchPairingSessions.get(pairId);
  if (!session) {
    return res.json({ paired: false, expired: true });
  }
  res.json({
    paired: session.paired,
    tokenReceived: !!session.token
  });
});

// 3. CORS Preflight & Capture Endpoint (Called from Monarch tab / bookmarklet / pass-through)
app.options('/api/monarch/capture-token', (req, res) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.sendStatus(204);
});

app.post('/api/monarch/capture-token', async (req, res) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');

  const { pairId, token } = req.body;
  if (!token || !token.trim()) {
    return res.status(400).json({ error: 'Token is required.' });
  }

  try {
    const cleanToken = token.trim();
    // Validate token briefly with GraphQL or save immediately
    await saveSettings({ monarch_token: cleanToken });

    if (pairId && monarchPairingSessions.has(pairId)) {
      const session = monarchPairingSessions.get(pairId);
      session.paired = true;
      session.token = cleanToken;
    }

    res.json({
      ok: true,
      message: 'Monarch Money session token captured and linked successfully!'
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to save captured token: ' + error.message });
  }
});

// 4. GET Callback / Pass-Through endpoint (Image / Script beacon support)
app.get('/api/monarch/callback', async (req, res) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');

  const { pairId, token } = req.query;
  if (!token || !token.trim()) {
    return res.status(400).send('Token parameter is missing.');
  }

  try {
    const cleanToken = token.trim();
    await saveSettings({ monarch_token: cleanToken });

    if (pairId && monarchPairingSessions.has(pairId)) {
      const session = monarchPairingSessions.get(pairId);
      session.paired = true;
      session.token = cleanToken;
    }

    res.send(`
      <!DOCTYPE html>
      <html>
        <head><title>Monarch Token Linked</title></head>
        <body style="font-family:sans-serif; text-align:center; padding:3rem; background:#0f172a; color:#f8fafc;">
          <h2 style="color:#10b981;">✅ Monarch Money Linked Successfully!</h2>
          <p>Your session token has been passed to Family App. You can close this window now.</p>
          <script>
            if (window.opener) {
              try { window.opener.postMessage({ type: 'MONARCH_TOKEN_CAPTURED', token: "${cleanToken}" }, '*'); } catch(e){}
            }
            setTimeout(() => { window.close(); }, 2000);
          </script>
        </body>
      </html>
    `);
  } catch (error) {
    res.status(500).send('Error saving token: ' + error.message);
  }
});

// 5. Direct login fallback if needed
app.post('/api/monarch/login', authenticate, requirePermission('settings_general', 'full'), async (req, res) => {
  const { email, password, totp } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required to log into Monarch Money.' });
  }

  try {
    const payload = {
      username: email.trim(),
      password: password,
      supports_mfa: true,
      trusted_device: false
    };
    if (totp && totp.trim()) {
      payload.totp = totp.trim();
    }

    const headers = {
      'Accept': 'application/json',
      'Client-Platform': 'web',
      'Content-Type': 'application/json',
      'User-Agent': 'MonarchMoneyAPI (https://github.com/hammem/monarchmoney)'
    };

    let response;
    let endpoint = 'https://api.monarchmoney.com/auth/login/';
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      if (response.status === 404 || response.status === 502) {
        endpoint = 'https://api.monarch.com/auth/login/';
        response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload)
        });
      }
    } catch (netErr) {
      endpoint = 'https://api.monarch.com/auth/login/';
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
    }

    const responseText = await response.text();
    let data = {};
    try {
      data = JSON.parse(responseText);
    } catch (e) {
      data = { text: responseText };
    }

    // Check for Multi-Factor Auth requirement
    if (response.status === 403 || (data && (data.detail === 'Multi-Factor Auth Required' || data.error_code === 'require_mfa' || data.error_code === 'mfa_required' || data.mfa_required))) {
      return res.json({
        requiresMFA: true,
        message: data.detail || 'Multi-Factor Authentication (2FA) is required. Please enter your 6-digit verification code.'
      });
    }

    if (!response.ok) {
      let errMsg = `Monarch login failed (HTTP ${response.status})`;
      if (data.detail) {
        errMsg = data.detail;
      } else if (data.error_code) {
        errMsg = data.error_code;
      } else if (data.non_field_errors && Array.isArray(data.non_field_errors)) {
        errMsg = data.non_field_errors.join(', ');
      } else if (data.message) {
        errMsg = data.message;
      }
      return res.status(400).json({ error: errMsg });
    }

    const token = data.token || data.key || data.auth_token;
    if (!token) {
      return res.status(400).json({ error: 'Monarch login succeeded but no token was returned in the response.' });
    }

    await saveSettings({ monarch_token: token });

    res.json({
      ok: true,
      token,
      message: 'Successfully authenticated with Monarch Money! Token captured and saved.'
    });
  } catch (error) {
    res.status(500).json({ error: 'Monarch authentication failed: ' + error.message });
  }
});

// 6. Disconnect Monarch Integration
app.post('/api/monarch/disconnect', authenticate, requirePermission('settings_general', 'full'), async (req, res) => {
  try {
    await saveSettings({ monarch_token: '' });
    res.json({ ok: true, message: 'Monarch Money integration disconnected.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 3. Test Monarch Connection
app.post('/api/monarch/test-connection', authenticate, requirePermission('settings_general', 'read'), async (req, res) => {
  const { token } = req.body;
  try {
    const query = `
      query TestConnection {
        accounts {
          id
          displayName
          currentBalance
        }
      }
    `;
    const data = await callMonarchGraphQL(query, {}, token);
    const accounts = data?.accounts || [];
    res.json({
      ok: true,
      accountCount: accounts.length,
      message: `Connected successfully! Found ${accounts.length} accounts.`
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

// 2. Fetch Monarch Accounts
app.get('/api/monarch/accounts', authenticate, async (req, res) => {
  try {
    const settings = await getSettings();
    if (!settings.monarch_token || !settings.monarch_token.trim()) {
      return res.status(400).json({ error: 'Monarch token not configured' });
    }

    const query = `
      query GetMonarchAccounts {
        accounts {
          id
          displayName
          currentBalance
          type {
            name
            display
          }
          subtype {
            name
            display
          }
          isAsset
          includeInNetWorth
          updatedAt
          mask
          credential {
            id
            institution {
              id
              name
            }
          }
        }
      }
    `;

    let data;
    try {
      data = await callMonarchGraphQL(query);
    } catch (err) {
      // Fallback query if credential or other optional field is rejected
      const fallbackQuery = `
        query GetMonarchAccountsFallback {
          accounts {
            id
            displayName
            currentBalance
            type {
              name
              display
            }
            subtype {
              name
              display
            }
            isAsset
            includeInNetWorth
            updatedAt
            mask
          }
        }
      `;
      data = await callMonarchGraphQL(fallbackQuery);
    }

    let enabledIds = [];
    if (settings.monarch_enabled_account_ids) {
      try {
        enabledIds = JSON.parse(settings.monarch_enabled_account_ids);
      } catch (e) {
        enabledIds = [];
      }
    }

    const rawAccounts = data?.accounts || [];
    const accounts = rawAccounts.map(acc => ({
      id: acc.id,
      displayName: acc.displayName || 'Unnamed Account',
      currentBalance: typeof acc.currentBalance === 'number' ? acc.currentBalance : 0,
      type: acc.type?.name || 'other',
      typeDisplay: acc.type?.display || acc.type?.name || 'Other',
      subtype: acc.subtype?.name || '',
      subtypeDisplay: acc.subtype?.display || '',
      isAsset: acc.isAsset !== false,
      includeInNetWorth: acc.includeInNetWorth !== false,
      updatedAt: acc.updatedAt,
      mask: acc.mask || '',
      institutionName: acc.credential?.institution?.name || ''
    }));

    res.json({
      accounts,
      enabledAccountIds: enabledIds
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 3. Fetch Monarch Recurring Transactions
app.get('/api/monarch/recurring', authenticate, async (req, res) => {
  try {
    const settings = await getSettings();
    if (!settings.monarch_token || !settings.monarch_token.trim()) {
      return res.status(400).json({ error: 'Monarch token not configured' });
    }

    const userTz = req.user?.timezone || 'America/New_York';
    const todayStr = getTzTodayStr(userTz);

    let mappings = {};
    if (settings.monarch_recurring_mappings) {
      try {
        mappings = JSON.parse(settings.monarch_recurring_mappings);
      } catch (e) {
        mappings = {};
      }
    }

    let items = [];

    // Strategy 1: recurringTransactionItems (official upcoming recurring query with date window)
    try {
      const now = new Date();
      const startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const endDate = new Date(now.getTime() + 120 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

      const query1 = `
        query Web_GetUpcomingRecurringTransactionItems($startDate: Date!, $endDate: Date!) {
          recurringTransactionItems(startDate: $startDate, endDate: $endDate) {
            stream {
              id
              frequency
              amount
              isApproximate
              merchant {
                id
                name
                logoUrl
              }
            }
            date
            isPast
            transactionId
            amount
            category {
              id
              name
            }
            account {
              id
              displayName
            }
          }
        }
      `;
      const data1 = await callMonarchGraphQL(query1, { startDate, endDate });
      const rawItems = data1?.recurringTransactionItems || [];

      if (rawItems.length > 0) {
        const streamMap = new Map();
        rawItems.forEach(item => {
          const streamId = item.stream?.id || item.merchant?.id || item.merchant?.name || item.transactionId || String(Math.random());
          const merchantName = item.stream?.merchant?.name || item.merchant?.name || 'Recurring Item';
          const amount = typeof item.stream?.amount === 'number' ? item.stream.amount : (typeof item.amount === 'number' ? item.amount : 0);
          const frequency = item.stream?.frequency || 'MONTHLY';
          const nextDate = item.date || '';
          const categoryName = item.category?.name || 'General';
          const accountName = item.account?.displayName || '';
          const accountId = item.account?.id || '';

          if (!streamMap.has(streamId)) {
            streamMap.set(streamId, {
              id: streamId,
              merchantName,
              amount: Math.abs(amount),
              frequency,
              startDate: nextDate,
              nextDate,
              categoryName,
              accountName,
              accountId
            });
          } else {
            const existing = streamMap.get(streamId);
            if (nextDate && (!existing.nextDate || (nextDate >= todayStr && (existing.nextDate < todayStr || nextDate < existing.nextDate)))) {
              existing.nextDate = nextDate;
            }
          }
        });
        items = Array.from(streamMap.values());
      }
    } catch (e1) {
      console.warn('Monarch recurringTransactionItems query failed:', e1.message);
    }

    // Strategy 2: recurringTransactionStreams
    if (items.length === 0) {
      try {
        const query2 = `
          query GetRecurringStreams {
            recurringTransactionStreams {
              id
              frequency
              amount
              isApproximate
              merchant {
                id
                name
              }
              category {
                id
                name
              }
              account {
                id
                displayName
              }
            }
          }
        `;
        const data2 = await callMonarchGraphQL(query2);
        const streams = data2?.recurringTransactionStreams || [];
        if (streams.length > 0) {
          items = streams.map(s => ({
            id: s.id,
            merchantName: s.merchant?.name || 'Recurring Stream',
            amount: typeof s.amount === 'number' ? Math.abs(s.amount) : 0,
            frequency: s.frequency || 'MONTHLY',
            startDate: todayStr,
            nextDate: todayStr,
            categoryName: s.category?.name || 'General',
            accountName: s.account?.displayName || '',
            accountId: s.account?.id || ''
          }));
        }
      } catch (e2) {
        console.warn('Monarch recurringTransactionStreams query failed:', e2.message);
      }
    }

    // Strategy 3: recurrenceGroups
    if (items.length === 0) {
      try {
        const query3 = `
          query GetRecurrenceGroups {
            recurrenceGroups {
              id
              name
              amount
              frequency
              startDate
              nextDate
              merchant {
                id
                name
              }
              category {
                id
                name
              }
              account {
                id
                displayName
              }
            }
          }
        `;
        const data3 = await callMonarchGraphQL(query3);
        const groups = data3?.recurrenceGroups || [];
        if (groups.length > 0) {
          items = groups.map(g => ({
            id: g.id,
            merchantName: g.merchant?.name || g.name || 'Recurring Item',
            amount: typeof g.amount === 'number' ? Math.abs(g.amount) : 0,
            frequency: g.frequency || 'MONTHLY',
            startDate: g.startDate || todayStr,
            nextDate: g.nextDate || todayStr,
            categoryName: g.category?.name || 'General',
            accountName: g.account?.displayName || '',
            accountId: g.account?.id || ''
          }));
        }
      } catch (e3) {
        console.warn('Monarch recurrenceGroups query failed:', e3.message);
      }
    }

    // Strategy 4: Fallback to scanning allTransactions with isRecurring = true
    if (items.length === 0) {
      try {
        const query4 = `
          query GetRecurringTransactionsFromList {
            allTransactions {
              results(limit: 100) {
                id
                amount
                date
                isRecurring
                merchant {
                  id
                  name
                }
                category {
                  id
                  name
                }
                account {
                  id
                  displayName
                }
              }
            }
          }
        `;
        const data4 = await callMonarchGraphQL(query4);
        const txs = (data4?.allTransactions?.results || []).filter(t => t.isRecurring);
        const txMap = new Map();
        txs.forEach(t => {
          const name = t.merchant?.name || 'Recurring Transaction';
          if (!txMap.has(name)) {
            txMap.set(name, {
              id: 'tx_rec_' + t.id,
              merchantName: name,
              amount: typeof t.amount === 'number' ? Math.abs(t.amount) : 0,
              frequency: 'MONTHLY',
              startDate: t.date || todayStr,
              nextDate: t.date || todayStr,
              categoryName: t.category?.name || 'General',
              accountName: t.account?.displayName || '',
              accountId: t.account?.id || ''
            });
          }
        });
        items = Array.from(txMap.values());
      } catch (e4) {
        console.warn('Monarch recurring from transactions query failed:', e4.message);
      }
    }

    const recurring = items.map(item => ({
      id: item.id,
      merchantName: item.merchantName || item.merchant?.name || 'Recurring Item',
      amount: typeof item.amount === 'number' ? Math.abs(item.amount) : 0,
      frequency: item.frequency || 'MONTHLY',
      startDate: item.startDate || todayStr,
      nextDate: item.nextDate || todayStr,
      categoryName: item.categoryName || item.category?.name || 'General',
      accountName: item.accountName || item.account?.displayName || '',
      accountId: item.accountId || item.account?.id || ''
    }));

    res.json({
      recurring,
      mappings
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 4. Sync Monarch Mappings & Save Settings
app.post('/api/monarch/sync', authenticate, async (req, res) => {
  const { enabledAccountIds, mappings } = req.body;
  try {
    const db = await getDb();
    const settings = await getSettings();
    const userTz = req.user?.timezone || 'America/New_York';
    const todayStr = getTzTodayStr(userTz);

    const newSettings = {};
    if (Array.isArray(enabledAccountIds)) {
      newSettings.monarch_enabled_account_ids = JSON.stringify(enabledAccountIds);
    }
    if (mappings && typeof mappings === 'object') {
      newSettings.monarch_recurring_mappings = JSON.stringify(mappings);
    }
    if (Object.keys(newSettings).length > 0) {
      await saveSettings(newSettings);
    }

    let syncedCount = 0;
    if (mappings && typeof mappings === 'object') {
      for (const [recId, item] of Object.entries(mappings)) {
        const itemType = item.type; // 'bill', 'subscription', 'none'
        const name = (item.name || item.merchantName || 'Recurring Item').trim();
        const amount = Math.abs(parseFloat(item.amount)) || 0;
        const cycle = (item.cycle || item.frequency || 'monthly').toLowerCase().includes('annual') ? 'annual' : 'monthly';
        const nextBillingDate = item.nextDate || item.next_billing_date || todayStr;
        const categoryOrTag = item.tag || item.category || 'Monarch Sync';
        const paymentMethod = item.accountName || item.paymentMethod || 'Monarch';

        if (itemType === 'bill') {
          // Check if existing in recurring_bills
          const existing = await db.get("SELECT id FROM recurring_bills WHERE monarch_recurring_id = ?", [recId]);
          if (existing) {
            await db.run(
              "UPDATE recurring_bills SET name = ?, amount = ?, billing_cycle = ?, next_billing_date = ?, tag = ?, active = 1, payment_method = ? WHERE id = ?",
              [name, amount, cycle, nextBillingDate, categoryOrTag, paymentMethod, existing.id]
            );
          } else {
            await db.run(
              "INSERT INTO recurring_bills (name, amount, billing_cycle, next_billing_date, tag, active, payment_method, monarch_recurring_id) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
              [name, amount, cycle, nextBillingDate, categoryOrTag, paymentMethod, recId]
            );
          }
          // Remove from subscriptions if previously synced there
          await db.run("DELETE FROM subscriptions WHERE monarch_recurring_id = ?", [recId]);
          syncedCount++;
        } else if (itemType === 'subscription') {
          // Check if existing in subscriptions
          const existing = await db.get("SELECT id FROM subscriptions WHERE monarch_recurring_id = ?", [recId]);
          if (existing) {
            await db.run(
              "UPDATE subscriptions SET name = ?, amount = ?, billing_cycle = ?, next_billing_date = ?, category = ?, active = 1, payment_method = ? WHERE id = ?",
              [name, amount, cycle, nextBillingDate, categoryOrTag, paymentMethod, existing.id]
            );
          } else {
            await db.run(
              "INSERT INTO subscriptions (name, amount, billing_cycle, next_billing_date, category, active, payment_method, monarch_recurring_id) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
              [name, amount, cycle, nextBillingDate, categoryOrTag, paymentMethod, recId]
            );
          }
          // Remove from recurring_bills if previously synced there
          await db.run("DELETE FROM recurring_bills WHERE monarch_recurring_id = ?", [recId]);
          syncedCount++;
        } else {
          // Excluded: remove from both tables if previously synced
          await db.run("DELETE FROM recurring_bills WHERE monarch_recurring_id = ?", [recId]);
          await db.run("DELETE FROM subscriptions WHERE monarch_recurring_id = ?", [recId]);
        }
      }
    }

    res.json({
      success: true,
      message: `Successfully synced ${syncedCount} items to Bills & Subscriptions.`,
      syncedCount
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 5. Money Dashboard Summary API
app.get('/api/monarch/summary', authenticate, async (req, res) => {
  try {
    const settings = await getSettings();
    if (!settings.monarch_token || !settings.monarch_token.trim()) {
      return res.json({ connected: false });
    }

    let enabledAccountIds = [];
    if (settings.monarch_enabled_account_ids) {
      try {
        enabledAccountIds = JSON.parse(settings.monarch_enabled_account_ids);
      } catch (e) {
        enabledAccountIds = [];
      }
    }

    const accountsQuery = `
      query GetMonarchAccountsSummary {
        accounts {
          id
          displayName
          currentBalance
          type {
            name
            display
          }
          subtype {
            name
            display
          }
          isAsset
          includeInNetWorth
          updatedAt
          mask
          credential {
            id
            institution {
              id
              name
            }
          }
        }
      }
    `;

    let accountsData;
    try {
      accountsData = await callMonarchGraphQL(accountsQuery);
    } catch (e) {
      const fallbackQuery = `
        query GetMonarchAccountsSummaryFallback {
          accounts {
            id
            displayName
            currentBalance
            type {
              name
              display
            }
            subtype {
              name
              display
            }
            isAsset
            includeInNetWorth
            updatedAt
            mask
          }
        }
      `;
      accountsData = await callMonarchGraphQL(fallbackQuery);
    }

    const allAccounts = accountsData?.accounts || [];
    
    // Filter to enabled accounts if user set specific accounts
    const filteredAccounts = enabledAccountIds.length > 0
      ? allAccounts.filter(acc => enabledAccountIds.includes(acc.id))
      : allAccounts;

    let totalCash = 0;
    let totalCreditDebt = 0;
    let totalInvestments = 0;
    let totalLoanDebt = 0;
    let totalAssets = 0;
    let totalLiabilities = 0;

    const categorizedAccounts = {
      cash: [],
      credit: [],
      investments: [],
      loans: [],
      other: []
    };

    filteredAccounts.forEach(acc => {
      const balance = typeof acc.currentBalance === 'number' ? acc.currentBalance : 0;
      const typeName = (acc.type?.name || '').toLowerCase();
      const subtypeName = (acc.subtype?.name || '').toLowerCase();
      const isAsset = acc.isAsset !== false;
      const includeInNetWorth = acc.includeInNetWorth !== false;

      const formattedAcc = {
        id: acc.id,
        displayName: acc.displayName || 'Account',
        currentBalance: balance,
        type: acc.type?.name || 'other',
        typeDisplay: acc.type?.display || acc.type?.name || 'Other',
        subtype: acc.subtype?.name || '',
        subtypeDisplay: acc.subtype?.display || '',
        isAsset,
        updatedAt: acc.updatedAt,
        mask: acc.mask || '',
        institutionName: acc.credential?.institution?.name || ''
      };

      if (typeName === 'depository' || typeName === 'cash' || subtypeName === 'checking' || subtypeName === 'savings' || subtypeName === 'cash') {
        categorizedAccounts.cash.push(formattedAcc);
        totalCash += balance;
      } else if (typeName === 'credit' || subtypeName === 'credit_card' || subtypeName === 'credit') {
        categorizedAccounts.credit.push(formattedAcc);
        totalCreditDebt += Math.abs(balance);
      } else if (typeName === 'investment' || typeName === 'brokerage' || subtypeName.includes('ira') || subtypeName.includes('401') || subtypeName.includes('brokerage')) {
        categorizedAccounts.investments.push(formattedAcc);
        totalInvestments += balance;
      } else if (typeName === 'loan' || typeName === 'mortgage' || subtypeName.includes('loan') || subtypeName.includes('mortgage')) {
        categorizedAccounts.loans.push(formattedAcc);
        totalLoanDebt += Math.abs(balance);
      } else {
        categorizedAccounts.other.push(formattedAcc);
      }

      if (includeInNetWorth) {
        if (isAsset) {
          totalAssets += balance;
        } else {
          totalLiabilities += Math.abs(balance);
        }
      }
    });

    const netWorth = totalAssets - totalLiabilities;

    // Fetch Recent Transactions from Monarch
    let recentTransactions = [];
    try {
      let rawTx = [];
      try {
        const txQuery1 = `
          query GetTransactionsList($offset: Int, $limit: Int, $orderBy: TransactionOrdering) {
            allTransactions {
              totalCount
              results(offset: $offset, limit: $limit, orderBy: $orderBy) {
                id
                amount
                pending
                date
                hideFromReports
                plaidName
                notes
                isRecurring
                category {
                  id
                  name
                }
                merchant {
                  name
                  id
                }
                account {
                  id
                  displayName
                  mask
                }
              }
            }
          }
        `;
        const txData = await callMonarchGraphQL(txQuery1, { offset: 0, limit: 40, orderBy: "date" });
        rawTx = txData?.allTransactions?.results || [];
      } catch (err1) {
        console.warn('Primary Monarch transactions query failed, trying fallback 1:', err1.message);
        try {
          const txQuery2 = `
            query GetTransactionsListFallback($offset: Int, $limit: Int) {
              allTransactions {
                results(offset: $offset, limit: $limit) {
                  id
                  amount
                  pending
                  date
                  notes
                  category {
                    id
                    name
                  }
                  merchant {
                    name
                    id
                  }
                  account {
                    id
                    displayName
                    mask
                  }
                }
              }
            }
          `;
          const txData2 = await callMonarchGraphQL(txQuery2, { offset: 0, limit: 40 });
          rawTx = txData2?.allTransactions?.results || [];
        } catch (err2) {
          console.warn('Fallback 1 Monarch transactions query failed, trying simple query:', err2.message);
          const txQuery3 = `
            query GetTransactionsSimple {
              allTransactions {
                results {
                  id
                  amount
                  pending
                  date
                  merchant {
                    name
                  }
                  category {
                    name
                  }
                  account {
                    id
                    displayName
                  }
                }
              }
            }
          `;
          const txData3 = await callMonarchGraphQL(txQuery3);
          rawTx = txData3?.allTransactions?.results || [];
        }
      }
      
      const enabledSet = new Set(filteredAccounts.map(a => a.id));
      const filteredTx = (enabledAccountIds.length > 0)
        ? rawTx.filter(t => !t.account?.id || enabledSet.has(t.account.id))
        : rawTx;

      recentTransactions = filteredTx.slice(0, 25).map(t => ({
        id: t.id,
        amount: typeof t.amount === 'number' ? t.amount : 0,
        date: t.date || '',
        merchantName: t.merchant?.name || 'Transaction',
        categoryName: t.category?.name || 'Uncategorized',
        accountName: t.account?.displayName || '',
        accountMask: t.account?.mask || '',
        pending: !!t.pending,
        notes: t.notes || ''
      }));
    } catch (e) {
      console.warn('Failed to fetch Monarch recent transactions:', e.message);
    }

    // Fetch upcoming bills and subscriptions from local SQLite
    const db = await getDb();
    const upcomingBills = await db.all(
      "SELECT * FROM recurring_bills WHERE active = 1 ORDER BY next_billing_date ASC LIMIT 8"
    );
    const upcomingSubscriptions = await db.all(
      "SELECT * FROM subscriptions WHERE active = 1 ORDER BY next_billing_date ASC LIMIT 8"
    );

    res.json({
      connected: true,
      netWorth,
      totalAssets,
      totalLiabilities,
      totalCash,
      totalCreditDebt,
      totalInvestments,
      totalLoanDebt,
      accountsByCategory: categorizedAccounts,
      totalAccountCount: filteredAccounts.length,
      recentTransactions,
      upcomingBills,
      upcomingSubscriptions
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// --- GAMES API ---

// 1. List games
// Sync Magic: The Gathering game info from MTG App if configured
async function syncMtgGame() {
  try {
    const db = await getDb();
    const settings = await getSettings();
    if (!settings.mtg_url || !settings.mtg_url.trim()) return;

    // Check if game entry already exists
    const existing = await db.get("SELECT * FROM games WHERE title = 'Magic: The Gathering'");
    if (existing) {
      if (existing.min_players !== 2 || existing.max_players !== 2 || existing.recommended_ages !== '13+') {
        await db.run(
          "UPDATE games SET min_players = 2, max_players = 2, recommended_ages = '13+' WHERE id = ?",
          [existing.id]
        );
      }
      return;
    }

    const baseUrl = settings.mtg_url.trim().replace(/\/$/, '');
    const url = `${baseUrl}/api/game`;
    const headers = { 'Accept': 'application/json' };
    if (settings.mtg_key) {
      headers['x-api-key'] = settings.mtg_key;
    }

    let gameData = {
      title: 'Magic: The Gathering',
      game_type: 'Card Game',
      min_players: 2,
      max_players: 2,
      recommended_ages: '13+',
      rating: 5
    };

    try {
      const response = await fetch(url, { headers, timeout: 5000 });
      if (response.ok) {
        const remoteData = await response.json();
        gameData = { ...gameData, ...remoteData, min_players: 2, max_players: 2, recommended_ages: '13+' };
      }
    } catch (e) {
      console.log(`[MTG Sync] API fetch failed, using default info: ${e.message}`);
    }

    await db.run(
      `INSERT INTO games (title, game_type, min_players, max_players, recommended_ages, rating) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [gameData.title, gameData.game_type, gameData.min_players, gameData.max_players, gameData.recommended_ages, gameData.rating]
    );
    console.log(`[MTG Sync] Auto-populated "Magic: The Gathering" in games database.`);
  } catch (err) {
    console.error(`[MTG Sync] Failed:`, err);
  }
}

app.get('/api/games', authenticate, async (req, res) => {
  try {
    await syncMtgGame();
    const db = await getDb();
    const games = await db.all("SELECT * FROM games ORDER BY title ASC");
    res.json(games);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET single game
app.get('/api/games/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const game = await db.get("SELECT * FROM games WHERE id = ?", [req.params.id]);
    if (!game) return res.status(404).json({ error: 'Game not found' });
    res.json(game);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 2. Add a game
app.post('/api/games', authenticate, async (req, res) => {
  const { title, game_type, min_players, max_players, recommended_ages, rating } = req.body;
  if (!title) {
    return res.status(400).json({ error: 'Game title is required' });
  }
  try {
    const db = await getDb();
    const result = await db.run(
      `INSERT INTO games (title, game_type, min_players, max_players, recommended_ages, rating) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        title, 
        game_type || 'Board', 
        parseInt(min_players, 10) || 1, 
        parseInt(max_players, 10) || 4, 
        recommended_ages || '', 
        parseInt(rating, 10) || 5
      ]
    );
    res.json({ id: result.lastID, title, game_type, min_players, max_players, recommended_ages, rating });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT (update) a game
app.put('/api/games/:id', authenticate, async (req, res) => {
  const { title, game_type, min_players, max_players, recommended_ages, rating } = req.body;
  try {
    const db = await getDb();
    const existing = await db.get("SELECT * FROM games WHERE id = ?", [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Game not found' });
    
    await db.run(
      `UPDATE games 
       SET title = ?, game_type = ?, min_players = ?, max_players = ?, recommended_ages = ?, rating = ?
       WHERE id = ?`,
      [
        title !== undefined ? title : existing.title,
        game_type !== undefined ? game_type : existing.game_type,
        min_players !== undefined ? parseInt(min_players, 10) : existing.min_players,
        max_players !== undefined ? parseInt(max_players, 10) : existing.max_players,
        recommended_ages !== undefined ? recommended_ages : existing.recommended_ages,
        rating !== undefined ? parseInt(rating, 10) : existing.rating,
        req.params.id
      ]
    );
    const updated = await db.get("SELECT * FROM games WHERE id = ?", [req.params.id]);
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 3. Delete a game
app.delete('/api/games/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    await db.run("DELETE FROM games WHERE id = ?", [req.params.id]);
    res.json({ message: 'Game deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 4. List play history
app.get('/api/games/history', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const history = await db.all(
      `SELECT h.*, g.title as game_title, g.game_type 
       FROM game_play_history h
       JOIN games g ON h.game_id = g.id
       ORDER BY h.played_at DESC`
    );
    res.json(history);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 5. Add a play history entry
app.post('/api/games/history', authenticate, async (req, res) => {
  const { game_id, players_count, winner, played_at, notes_content } = req.body;
  if (!game_id) {
    return res.status(400).json({ error: 'game_id is required' });
  }
  try {
    const db = await getDb();
    const logDate = played_at || new Date().toISOString();
    
    let notes_file = null;
    if (notes_content !== undefined && notes_content !== null) {
      const notesDir = path.join(__dirname, 'public', 'game_notes');
      if (!fs.existsSync(notesDir)) {
        fs.mkdirSync(notesDir, { recursive: true });
      }
      const filename = `game_play_${Date.now()}_${Math.floor(Math.random() * 1000)}.md`;
      fs.writeFileSync(path.join(notesDir, filename), notes_content, 'utf8');
      notes_file = `/game_notes/${filename}`;
    }

    const result = await db.run(
      `INSERT INTO game_play_history (game_id, players_count, winner, played_at, notes_file)
       VALUES (?, ?, ?, ?, ?)`,
      [
        parseInt(game_id, 10),
        players_count ? parseInt(players_count, 10) : null,
        winner || 'Pending',
        logDate,
        notes_file
      ]
    );
    res.json({ id: result.lastID, game_id, players_count, winner: winner || 'Pending', played_at: logDate, notes_file });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 6. Update a play history entry
app.put('/api/games/history/:id', authenticate, async (req, res) => {
  const { winner, players_count, played_at, notes_content } = req.body;
  try {
    const db = await getDb();
    const existing = await db.get("SELECT * FROM game_play_history WHERE id = ?", [req.params.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Play history log not found' });
    }
    const updatedWinner = winner !== undefined ? winner : existing.winner;
    const updatedPlayers = players_count !== undefined ? (players_count ? parseInt(players_count, 10) : null) : existing.players_count;
    const updatedDate = played_at !== undefined ? played_at : existing.played_at;

    let notes_file = existing.notes_file;
    if (notes_content !== undefined) {
      const notesDir = path.join(__dirname, 'public', 'game_notes');
      if (!fs.existsSync(notesDir)) {
        fs.mkdirSync(notesDir, { recursive: true });
      }
      let filename;
      if (notes_file && notes_file.startsWith('/game_notes/')) {
        filename = notes_file.replace('/game_notes/', '');
      } else {
        filename = `game_play_${Date.now()}_${Math.floor(Math.random() * 1000)}.md`;
        notes_file = `/game_notes/${filename}`;
      }
      fs.writeFileSync(path.join(notesDir, filename), notes_content || '', 'utf8');
    }

    await db.run(
      `UPDATE game_play_history 
       SET winner = ?, players_count = ?, played_at = ?, notes_file = ? 
       WHERE id = ?`,
      [updatedWinner, updatedPlayers, updatedDate, notes_file, req.params.id]
    );
    res.json({ id: req.params.id, winner: updatedWinner, players_count: updatedPlayers, played_at: updatedDate, notes_file });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 6.5. Get markdown notes content for a play history entry
app.get('/api/games/history/:id/notes', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const log = await db.get("SELECT notes_file FROM game_play_history WHERE id = ?", [req.params.id]);
    if (!log || !log.notes_file) {
      return res.status(404).json({ error: 'Notes file not found' });
    }
    
    const filename = log.notes_file.replace('/game_notes/', '');
    const notesPath = path.join(__dirname, 'public', 'game_notes', filename);
    
    if (!fs.existsSync(notesPath)) {
      return res.status(404).json({ error: 'Notes file does not exist on disk' });
    }
    
    const content = fs.readFileSync(notesPath, 'utf8');
    res.setHeader('Content-Type', 'text/plain');
    res.send(content);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 7. Delete a play history entry
app.delete('/api/games/history/:id', authenticate, async (req, res) => {
  if (req.user.role_name !== 'Administrator') {
    return res.status(403).json({ error: 'Only administrators can delete game play logs.' });
  }
  try {
    const db = await getDb();
    await db.run("DELETE FROM game_play_history WHERE id = ?", [req.params.id]);
    res.json({ message: 'Play log deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// --- M365 BACKGROUND SYNC IMPLEMENTATION ---

async function syncTasksForUser(userId) {
  const token = await getValidM365Token(userId);
  if (!token) return;

  const db = await getDb();

  try {
    const listRes = await fetch('https://graph.microsoft.com/v1.0/me/todo/lists', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!listRes.ok) {
      console.error(`Failed to fetch todo lists from MS Graph for user ${userId}:`, await listRes.text());
      return;
    }
    const listData = await listRes.json();
    const msLists = listData.value || [];

    for (const ml of msLists) {
      let localList = await db.get("SELECT * FROM todo_lists WHERE m365_list_id = ?", [ml.id]);
      if (!localList) {
        const res = await db.run(
          "INSERT INTO todo_lists (name, description, list_type, m365_list_id) VALUES (?, ?, 'm365', ?)",
          [ml.displayName, 'Synced from Microsoft To-Do', ml.id]
        );
        localList = { id: res.lastID, name: ml.displayName, m365_list_id: ml.id, list_type: 'm365' };
      } else if (localList.name !== ml.displayName) {
        await db.run("UPDATE todo_lists SET name = ? WHERE id = ?", [ml.displayName, localList.id]);
      }

      const taskRes = await fetch(`https://graph.microsoft.com/v1.0/me/todo/lists/${ml.id}/tasks`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!taskRes.ok) continue;
      const taskData = await taskRes.json();
      const msTasks = taskData.value || [];

      for (const mt of msTasks) {
        let localTask = await db.get("SELECT * FROM todo_tasks WHERE m365_task_id = ?", [mt.id]);
        const isCompleted = mt.status === 'completed' ? 'completed' : 'pending';
        
        let dueDate = null;
        if (mt.dueDateTime && mt.dueDateTime.dateTime) {
          dueDate = mt.dueDateTime.dateTime.split('T')[0];
        }

        const bodyContent = mt.body?.content || '';

        if (!localTask) {
          await db.run(
            "INSERT INTO todo_tasks (list_id, title, description, assigned_to, status, due_date, m365_task_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
            [localList.id, mt.title, bodyContent, userId, isCompleted, dueDate, mt.id]
          );
        } else {
          if (localTask.status !== isCompleted || localTask.due_date !== dueDate || localTask.title !== mt.title || localTask.description !== bodyContent) {
            await db.run(
              "UPDATE todo_tasks SET status = ?, due_date = ?, title = ?, description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
              [isCompleted, dueDate, mt.title, bodyContent, localTask.id]
            );
          }
        }
      }
    }

    const unsyncedTasks = await db.all(`
      SELECT t.*, l.m365_list_id 
      FROM todo_tasks t
      JOIN todo_lists l ON t.list_id = l.id
      WHERE l.list_type = 'm365' AND t.m365_task_id IS NULL
    `);

    for (const ut of unsyncedTasks) {
      if (!ut.m365_list_id) continue;

      const body = {
        title: ut.title,
        body: {
          contentType: "text",
          content: ut.description || ""
        }
      };

      if (ut.due_date) {
        body.dueDateTime = {
          dateTime: ut.due_date + "T12:00:00",
          timeZone: "UTC"
        };
      }

      const res = await fetch(`https://graph.microsoft.com/v1.0/me/todo/lists/${ut.m365_list_id}/tasks`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });

      if (res.ok) {
        const data = await res.json();
        await db.run("UPDATE todo_tasks SET m365_task_id = ? WHERE id = ?", [data.id, ut.id]);
      }
    }

    const updatedTasks = await db.all(`
      SELECT t.*, l.m365_list_id 
      FROM todo_tasks t
      JOIN todo_lists l ON t.list_id = l.id
      WHERE l.list_type = 'm365' AND t.m365_task_id IS NOT NULL AND t.updated_at > t.created_at
    `);

    for (const ut of updatedTasks) {
      const statusStr = ut.status === 'completed' ? 'completed' : 'notStarted';
      const body = {
        status: statusStr,
        title: ut.title,
        body: {
          contentType: "text",
          content: ut.description || ""
        }
      };

      if (ut.due_date) {
        body.dueDateTime = {
          dateTime: ut.due_date + "T12:00:00",
          timeZone: "UTC"
        };
      }

      await fetch(`https://graph.microsoft.com/v1.0/me/todo/lists/${ut.m365_list_id}/tasks/${ut.m365_task_id}`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });
    }

  } catch (err) {
    console.error("Error in syncTasksForUser:", err);
  }
}

async function syncCalendarForUser(userId) {
  const user = await getUserById(userId);
  if (!user) return;

  let mappings = {};
  if (user.calendar_sync_mappings) {
    try {
      mappings = JSON.parse(user.calendar_sync_mappings);
    } catch (e) {}
  }
  if (!mappings.events && user.calendar_guid) {
    mappings.events = user.calendar_guid;
  }

  // If no calendars are mapped to any M365 calendar, skip
  const hasAnyMapping = Object.values(mappings).some(v => Boolean(v && v.trim()));
  if (!hasAnyMapping) return;

  const token = await getValidM365Token(userId);
  if (!token) return;

  const db = await getDb();

  const getCalendarEventsUrl = (calId) => {
    if (!calId || calId === 'default') {
      return 'https://graph.microsoft.com/v1.0/me/events';
    }
    return `https://graph.microsoft.com/v1.0/me/calendars/${calId}/events`;
  };

  try {
    const userTz = normalizeTimezone(user.timezone);

    // 1. SYNC EVENTS (Standard Events)
    if (mappings.events && mappings.events.trim()) {
      const targetCalId = mappings.events.trim();
      const calUrl = getCalendarEventsUrl(targetCalId);
      
      const calRes = await fetch(`${calUrl}?$top=100`, {
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Prefer': `outlook.timezone="${userTz}"`
        }
      });

      if (calRes.ok) {
        const calData = await calRes.json();
        const msEvents = calData.value || [];

        for (const me of msEvents) {
          let localEvent = await db.get("SELECT * FROM calendar_events WHERE m365_event_id = ?", [me.id]);
          
          const title = me.subject || 'No Title';
          const description = me.body?.content || '';
          const start = formatToMinutes(me.start?.dateTime);
          const end = formatToMinutes(me.end?.dateTime);
          const location = me.location?.displayName || '';

          if (!localEvent) {
            await db.run(
              "INSERT INTO calendar_events (title, description, start_time, end_time, location, event_type, m365_event_id) VALUES (?, ?, ?, ?, ?, 'event', ?)",
              [title, description, start, end, location, me.id]
            );
          } else {
            if (localEvent.title !== title || localEvent.description !== description || formatToMinutes(localEvent.start_time) !== start || formatToMinutes(localEvent.end_time) !== end || localEvent.location !== location) {
              await db.run(
                "UPDATE calendar_events SET title = ?, description = ?, start_time = ?, end_time = ?, location = ?, updated_at = created_at WHERE id = ?",
                [title, description, start, end, location, localEvent.id]
              );
            }
          }
        }
      }

      const unsyncedEvents = await db.all("SELECT * FROM calendar_events WHERE (event_type = 'event' OR event_type IS NULL) AND m365_event_id IS NULL");
      for (const ue of unsyncedEvents) {
        const body = {
          subject: ue.title,
          body: { contentType: "html", content: ue.description || "" },
          start: {
            dateTime: ue.start_time.includes('T') ? ue.start_time : ue.start_time + "T09:00:00",
            timeZone: userTz
          },
          end: {
            dateTime: ue.end_time.includes('T') ? ue.end_time : ue.end_time + "T10:00:00",
            timeZone: userTz
          },
          location: { displayName: ue.location || "" }
        };

        const res = await fetch(calUrl, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        if (res.ok) {
          const data = await res.json();
          await db.run("UPDATE calendar_events SET m365_event_id = ? WHERE id = ?", [data.id, ue.id]);
        }
      }

      const updatedEvents = await db.all("SELECT * FROM calendar_events WHERE (event_type = 'event' OR event_type IS NULL) AND m365_event_id IS NOT NULL AND updated_at > created_at");
      for (const ue of updatedEvents) {
        const body = {
          subject: ue.title,
          body: { contentType: "html", content: ue.description || "" },
          start: {
            dateTime: ue.start_time.includes('T') ? ue.start_time : ue.start_time + "T09:00:00",
            timeZone: userTz
          },
          end: {
            dateTime: ue.end_time.includes('T') ? ue.end_time : ue.end_time + "T10:00:00",
            timeZone: userTz
          },
          location: { displayName: ue.location || "" }
        };

        const patchRes = await fetch(`https://graph.microsoft.com/v1.0/me/events/${ue.m365_event_id}`, {
          method: 'PATCH',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        if (patchRes.ok) {
          await db.run("UPDATE calendar_events SET updated_at = created_at WHERE id = ?", [ue.id]);
        }
      }
    }

    // 2. SYNC HOLIDAYS (if mapped)
    if (mappings.holidays && mappings.holidays.trim()) {
      const targetCalId = mappings.holidays.trim();
      const calUrl = getCalendarEventsUrl(targetCalId);
      const unsyncedHolidays = await db.all("SELECT * FROM calendar_events WHERE event_type = 'holiday' AND m365_event_id IS NULL");

      for (const uh of unsyncedHolidays) {
        const dateOnly = uh.start_time.split('T')[0];
        const body = {
          subject: `🎉 ${uh.title}`,
          isAllDay: true,
          body: { contentType: "html", content: uh.description || "US Holiday" },
          start: { dateTime: `${dateOnly}T00:00:00`, timeZone: userTz },
          end: { dateTime: `${dateOnly}T23:59:59`, timeZone: userTz }
        };

        const res = await fetch(calUrl, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        if (res.ok) {
          const data = await res.json();
          await db.run("UPDATE calendar_events SET m365_event_id = ? WHERE id = ?", [data.id, uh.id]);
        }
      }
    }

  } catch (err) {
    console.error("Error in syncCalendarForUser:", err);
  }
}

async function checkDueTodayNotifications() {
  try {
    const db = await getDb();
    const userTz = 'America/New_York';
    const todayStr = getTzTodayStr(userTz);
    
    // 1. Check Subscriptions
    const activeSubs = await db.all("SELECT * FROM subscriptions WHERE active = 1 AND next_billing_date = ?", [todayStr]);
    for (const sub of activeSubs) {
      const title = `Subscription Due: ${sub.name}`;
      const alreadySent = await db.get(
        "SELECT id FROM notification_logs WHERE event_type = 'Subscription Due Today' AND title = ? AND created_at > datetime('now', '-24 hours')",
        [title]
      );
      if (!alreadySent) {
        await sendNotification(
          title,
          `Your subscription "${sub.name}" for $${sub.amount} is due today (${todayStr}).`,
          'Subscription Due Today'
        );
      }
    }

    // 2. Check Recurring Bills
    const activeBills = await db.all("SELECT * FROM recurring_bills WHERE active = 1 AND next_billing_date = ?", [todayStr]);
    for (const bill of activeBills) {
      const title = `Bill Due: ${bill.name}`;
      const alreadySent = await db.get(
        "SELECT id FROM notification_logs WHERE event_type = 'Bill Due Today' AND title = ? AND created_at > datetime('now', '-24 hours')",
        [title]
      );
      if (!alreadySent) {
        await sendNotification(
          title,
          `Your bill "${bill.name}" for $${bill.amount} is due today (${todayStr}).`,
          'Bill Due Today'
        );
      }
    }
  } catch (err) {
    console.error("Error checking due today notifications:", err);
  }
}

async function syncAllUsersM365() {
  try {
    const db = await getDb();
    
    // Run due today notifications check
    await checkDueTodayNotifications();
    
    const users = await db.all("SELECT id, username, calendar_guid, calendar_sync_mappings FROM users WHERE m365_access_token IS NOT NULL");
    for (const u of users) {
      console.log(`Running background M365 sync for user: ${u.username}`);
      await syncTasksForUser(u.id);
      if (u.calendar_guid || u.calendar_sync_mappings) {
        await syncCalendarForUser(u.id);
      }
    }
  } catch (err) {
    console.error("Scheduled background sync failed:", err);
  }
}

// Run background sync every 1 hour (3,600,000 ms)
setInterval(syncAllUsersM365, 3600000);



// --- RECIPE ENDPOINTS ---

// GET /api/recipes - Search and list recipes
app.get('/api/recipes', authenticate, requirePermission('recipes', 'read'), async (req, res) => {
  try {
    const search = req.query.q || '';
    const recipes = await getAllRecipes(search);
    res.json(recipes);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/recipes/recent - Get most recently added recipes (up to 10)
app.get('/api/recipes/recent', authenticate, async (req, res) => {
  try {
    const list = await getRecentRecipes(10);
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/recipes/:id - Get specific recipe details
app.get('/api/recipes/:id', authenticate, requirePermission('recipes', 'read'), async (req, res) => {
  try {
    const recipe = await getRecipeById(req.params.id);
    if (!recipe) {
      return res.status(404).json({ error: 'Recipe not found' });
    }
    res.json(recipe);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/recipes - Create recipe manually
app.post('/api/recipes', authenticate, requirePermission('recipes', 'full'), upload.single('image'), async (req, res) => {
  try {
    let recipeData = req.body;
    if (req.body && req.body.recipe) {
      recipeData = typeof req.body.recipe === 'string' ? JSON.parse(req.body.recipe) : req.body.recipe;
    }
    if (req.file) {
      recipeData.image_path = `/uploads/${req.file.filename}`;
    }
    const id = await createRecipe(recipeData);
    sendNotification('Recipe Added', `A new recipe has been added: "${recipeData.title || 'Untitled Recipe'}".`, 'Recipe Added');
    return res.status(201).json({ id, message: 'Recipe created successfully' });
  } catch (error) {
    console.error('Error creating recipe:', error);
    return res.status(500).json({ error: error.message });
  }
});
app.post('/api/recipes_legacy', authenticate, requirePermission('recipes', 'full'), upload.single('image'), async (req, res) => {
  try {
    const recipeData = JSON.parse(req.body.recipe);
    if (req.file) {
      recipeData.image_path = `/uploads/${req.file.filename}`;
    }
    const id = await createRecipe(recipeData);
    sendNotification('Recipe Added', `A new recipe has been added: "${recipeData.title || 'Untitled Recipe'}".`, 'Recipe Added');
    res.status(201).json({ id, message: 'Recipe created successfully' });
  } catch (error) {
    console.error('Error creating recipe:', error);
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/recipes/:id - Update recipe
app.put('/api/recipes/:id', authenticate, requirePermission('recipes', 'full'), upload.single('image'), async (req, res) => {
  try {
    let recipeData = req.body;
    if (req.body && req.body.recipe) {
      recipeData = typeof req.body.recipe === 'string' ? JSON.parse(req.body.recipe) : req.body.recipe;
    }
    if (req.file) {
      recipeData.image_path = `/uploads/${req.file.filename}`;
    }
    await updateRecipe(req.params.id, recipeData);
    return res.json({ id: Number(req.params.id), message: 'Recipe updated successfully' });
  } catch (error) {
    console.error('Error updating recipe:', error);
    return res.status(500).json({ error: error.message });
  }
});
app.put('/api/recipes_legacy/:id', authenticate, requirePermission('recipes', 'full'), upload.single('image'), async (req, res) => {
  try {
    const recipeData = JSON.parse(req.body.recipe);
    if (req.file) {
      recipeData.image_path = `/uploads/${req.file.filename}`;
    }
    await updateRecipe(req.params.id, recipeData);
    res.json({ id: Number(req.params.id), message: 'Recipe updated successfully' });
  } catch (error) {
    console.error('Error updating recipe:', error);
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/recipes/:id - Delete recipe
app.delete('/api/recipes/:id', authenticate, requirePermission('recipes', 'full'), async (req, res) => {
  try {
    const recipe = await getRecipeById(req.params.id);
    if (recipe && recipe.image_path) {
      const fullPath = path.join(DATA_DIR, recipe.image_path.replace(/^\//, ''));
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    }
    const success = await deleteRecipe(req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Recipe not found' });
    }
    if (recipe) {
      sendNotification('Recipe Deleted', `The recipe "${recipe.title}" has been deleted.`, 'Recipe Deleted');
    }
    res.json({ message: 'Recipe deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/recipes/:id/toggle-favorite - Toggle recipe favorite status
app.post('/api/recipes/:id/toggle-favorite', authenticate, requirePermission('recipes', 'full'), async (req, res) => {
  try {
    const { id } = req.params;
    const favorite = await toggleRecipeFavorite(id);
    res.json({ favorite, message: 'Recipe favorite status updated' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- BULK ACTION RECIPES ENDPOINTS ---

// POST /api/recipes/bulk-delete
app.post('/api/recipes/bulk-delete', authenticate, requirePermission('recipes', 'full'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'No recipe IDs provided' });
    }

    const db = await getDb();
    await db.run('BEGIN TRANSACTION');
    try {
      for (const id of ids) {
        const recipe = await getRecipeById(id);
        if (recipe && recipe.image_path) {
          const fullPath = path.join(DATA_DIR, recipe.image_path.replace(/^\//, ''));
          if (fs.existsSync(fullPath)) {
            fs.unlinkSync(fullPath);
          }
        }
        await deleteRecipe(id);
        if (recipe) {
          sendNotification('Recipe Deleted', `The recipe "${recipe.title}" has been deleted.`, 'Recipe Deleted');
        }
      }
      await db.run('COMMIT');
      res.json({ message: `Successfully deleted ${ids.length} recipes.` });
    } catch (error) {
      await db.run('ROLLBACK');
      throw error;
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/recipes/:id/export - Export single recipe as docx
app.get('/api/recipes/:id/export', authenticate, requirePermission('recipes', 'read'), async (req, res) => {
  try {
    const { id } = req.params;
    const recipe = await getRecipeById(id);
    if (!recipe) {
      return res.status(404).json({ error: 'Recipe not found' });
    }

    const templateId = req.query.templateId;
    let templateRecord;
    if (templateId) {
      templateRecord = await getTemplateById(templateId);
    } else {
      templateRecord = await getDefaultTemplate();
    }

    if (!templateRecord) {
      return res.status(404).json({ error: 'No document template found.' });
    }

    const templateFullPath = path.join(DATA_DIR, templateRecord.file_path.replace(/^\//, ''));
    if (!fs.existsSync(templateFullPath)) {
      return res.status(404).json({ error: 'Template file not found on disk' });
    }

    const docBuffer = renderRecipeDocx(templateFullPath, recipe);
    const safeTitle = (recipe.title || 'untitled_recipe').replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'untitled_recipe';
    
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.docx"`);
    res.send(docBuffer);
  } catch (error) {
    console.error('Recipe export failed:', error);
    res.status(500).json({ error: 'Recipe export failed: ' + error.message });
  }
});

// POST /api/recipes/bulk-export
app.post('/api/recipes/bulk-export', authenticate, requirePermission('recipes', 'read'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'No recipe IDs provided' });
    }

    const templateId = req.query.templateId;
    let templateRecord;
    if (templateId) {
      templateRecord = await getTemplateById(templateId);
    } else {
      templateRecord = await getDefaultTemplate();
    }

    if (!templateRecord) {
      return res.status(404).json({ error: 'No document template found.' });
    }

    const templateFullPath = path.join(DATA_DIR, templateRecord.file_path.replace(/^\//, ''));
    if (!fs.existsSync(templateFullPath)) {
      return res.status(404).json({ error: 'Template file not found on disk' });
    }

    const zip = new PizZip();
    for (const id of ids) {
      const recipe = await getRecipeById(id);
      if (recipe) {
        const docBuffer = renderRecipeDocx(templateFullPath, recipe);
        const safeTitle = (recipe.title || 'untitled_recipe').replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'untitled_recipe';
        zip.file(`${safeTitle}.docx`, docBuffer);
      }
    }

    const zipBuffer = zip.generate({
      type: 'nodebuffer',
      compression: 'DEFLATE',
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="recipes_export.zip"');
    res.send(zipBuffer);
  } catch (error) {
    console.error('Bulk export failed:', error);
    res.status(500).json({ error: 'Bulk export failed: ' + error.message });
  }
});

// --- OCR SCREENSHOT ENDPOINT ---

// POST /api/recipes/ocr - Upload and parse screenshot
app.post('/api/recipes/ocr', authenticate, requirePermission('recipes', 'full'), upload.single('screenshot'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file uploaded' });
    }
    
    console.log(`Running OCR on file: ${req.file.path}`);
    const parsedRecipe = await parseRecipeImage(req.file.path);
    
    // We keep the file in uploads so it can be associated with the recipe image if desired
    parsedRecipe.image_path = `/uploads/${req.file.filename}`;
    
    res.json(parsedRecipe);
  } catch (error) {
    console.error('OCR parsing failed:', error);
    res.status(500).json({ error: error.message });
  }
});

// --- CSV IMPORT ENDPOINT ---

// POST /api/recipes/csv - Bulk upload recipes via CSV
app.post('/api/recipes/csv', authenticate, requirePermission('recipes', 'full'), upload.single('csvfile'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No CSV file uploaded' });
  }

  const results = [];
  fs.createReadStream(req.file.path)
    .pipe(csv())
    .on('data', (data) => results.push(data))
    .on('end', async () => {
      // Clean up uploaded CSV file
      fs.unlinkSync(req.file.path);

      try {
        let importedCount = 0;
        for (const row of results) {
          // Required field: Title
          if (!row.title || !row.title.trim()) continue;

          // Parse ingredients: format separated by semicolon
          const ingredients = [];
          if (row.ingredients) {
            const rawIngs = row.ingredients.split(';');
            for (const raw of rawIngs) {
              if (raw.trim()) {
                ingredients.push(parseIngredientLine(raw));
              }
            }
          }

          // Parse instructions: format separated by semicolon
          const instructions = [];
          if (row.instructions) {
            const rawInsts = row.instructions.split(';');
            rawInsts.forEach((inst, index) => {
              if (inst.trim()) {
                instructions.push({
                  step_number: index + 1,
                  instruction_text: inst.trim()
                });
              }
            });
          }

          await createRecipe({
            title: row.title.trim(),
            description: row.description || '',
            prep_time: parseInt(row.prep_time, 10) || null,
            cook_time: parseInt(row.cook_time, 10) || null,
            servings: parseInt(row.servings, 10) || null,
            ingredients,
            instructions,
            image_path: row.image_path || '',
            source_url: row.source_url || ''
          });
          importedCount++;
        }

        res.json({ message: `Successfully imported ${importedCount} recipes.` });
      } catch (error) {
        console.error('Failed to import CSV:', error);
        res.status(500).json({ error: 'Failed to parse and save recipes from CSV: ' + error.message });
      }
    });
});

// GET /api/dashboard/stats - Fetch counts and expiring item stats for home dashboard widgets
app.get('/api/dashboard/stats', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    
    // Helper to parse date locally
    const parseLocalDate = (dateStr) => {
      if (!dateStr) return null;
      const cleanStr = dateStr.split('T')[0].split(' ')[0];
      const parts = cleanStr.split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
          return new Date(year, month, day);
        }
      }
      const d = new Date(dateStr);
      d.setHours(0, 0, 0, 0);
      return d;
    };

    // 1. Recipes Count
    const recipesCountRow = await db.get('SELECT COUNT(*) as count FROM recipes');
    const recipesCount = recipesCountRow ? recipesCountRow.count : 0;

    // 2. Shopping List Items Count (unchecked, using bulletproof subquery UNION)
    const shoppingItemsCountRow = await db.get(`
      SELECT COUNT(*) as count
      FROM shopping_list_items
      WHERE list_id IN (
        SELECT id FROM shopping_lists WHERE owner_id = ?
        UNION
        SELECT list_id FROM shopping_list_shares WHERE shared_with_user_id = ?
      ) AND (is_checked = 0 OR is_checked IS NULL)
    `, [req.user.id, req.user.id]);
    const shoppingItemsCount = shoppingItemsCountRow ? shoppingItemsCountRow.count : 0;

    // 3. Expiring Inventory (<= 5 days)
    const inventoryItems = await db.all('SELECT expiration_date, percentage_used FROM inventory');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiringInventoryCount = inventoryItems.filter(item => {
      if (!item.expiration_date) return false;
      if (item.percentage_used >= 100) return false;
      const expDate = parseLocalDate(item.expiration_date);
      if (!expDate) return false;
      const diffTime = expDate - today;
      const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
      return diffDays <= 5;
    }).length;

    // 4. Expiring Leftovers (<= 3 days)
    const leftoversItems = await db.all('SELECT expiration_date FROM leftovers');
    const expiringLeftoversCount = leftoversItems.filter(item => {
      if (!item.expiration_date) return false;
      const expDate = parseLocalDate(item.expiration_date);
      if (!expDate) return false;
      const diffTime = expDate - today;
      const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
      return diffDays <= 3;
    }).length;

    res.json({
      shoppingItemsCount,
      recipesCount,
      expiringInventoryCount,
      expiringLeftoversCount
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- WEEKLY MENU PLANNERS ---

// GET /api/menu - Get current plan
app.get('/api/menu', authenticate, requirePermission('planner', 'read'), async (req, res) => {
  try {
    const menu = await getWeeklyMenu(req.query.week_start || null);
    res.json(menu);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/menu - Add or update a menu entry
app.post('/api/menu', authenticate, requirePermission('planner', 'full'), async (req, res) => {
  try {
    const { id, day_of_week, meal_type, recipe_id, leftover_id, has_leftovers, custom_meal, servings, tags, assigned_people, assigned_user_ids, week_start } = req.body;
    
    let resolvedPeople = assigned_people;
    if (Array.isArray(assigned_user_ids) && assigned_user_ids.length > 0) {
      try {
        const db = await getDb();
        const placeholders = assigned_user_ids.map(() => '?').join(',');
        const users = await db.all(`SELECT display_name, username FROM users WHERE id IN (${placeholders})`, assigned_user_ids);
        const names = users.map(u => u.display_name || u.username).filter(Boolean);
        if (names.length > 0) {
          resolvedPeople = names.join(', ');
        }
      } catch (e) {
        console.error('Failed to resolve assigned_user_ids:', e);
      }
    }

    let entryId = id;
    if (id) {
      // Update existing entry
      await updateWeeklyMenuEntry(id, recipe_id || null, leftover_id || null, has_leftovers || 0, custom_meal || null, servings || null, tags || null, resolvedPeople || null);
    } else {
      // Create new entry
      if (!day_of_week || !meal_type) {
        return res.status(400).json({ error: 'Missing day_of_week or meal_type in request payload.' });
      }
      entryId = await addWeeklyMenuEntry(day_of_week, meal_type, recipe_id || null, leftover_id || null, has_leftovers || 0, custom_meal || null, servings || null, tags || null, resolvedPeople || null, week_start || null);
    }
    
    try {
      let mealName = 'Cleared';
      if (custom_meal) {
        mealName = custom_meal;
      } else if (recipe_id) {
        const recipe = await getRecipeById(recipe_id);
        if (recipe) mealName = recipe.title;
      } else if (leftover_id) {
        const db = await getDb();
        const leftover = await db.get("SELECT name FROM leftovers WHERE id = ?", [leftover_id]);
        if (leftover) mealName = `Leftover: ${leftover.name}`;
      }
      
      let finalDay = day_of_week;
      let finalMeal = meal_type;
      if (id && (!finalDay || !finalMeal)) {
        const db = await getDb();
        const existing = await db.get("SELECT day_of_week, meal_type FROM weekly_menu WHERE id = ?", [id]);
        if (existing) {
          finalDay = existing.day_of_week;
          finalMeal = existing.meal_type;
        }
      }
      sendNotification(
        'Meal Plan Updated',
        `The meal plan for ${finalDay || ''} ${finalMeal || ''} has been updated to "${mealName}".`,
        'Meal Plan Updated'
      );
    } catch (err) {
      console.error('Failed to trigger Meal Plan Updated notification:', err.message);
    }

    res.json({ message: 'Menu updated successfully', id: entryId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/menu/:id - Update an existing menu entry
app.put('/api/menu/:id', authenticate, requirePermission('planner', 'full'), async (req, res) => {
  try {
    const { id } = req.params;
    const { recipe_id, leftover_id, has_leftovers, custom_meal, servings, tags, assigned_people, assigned_user_ids } = req.body;
    
    let resolvedPeople = assigned_people;
    if (Array.isArray(assigned_user_ids) && assigned_user_ids.length > 0) {
      try {
        const db = await getDb();
        const placeholders = assigned_user_ids.map(() => '?').join(',');
        const users = await db.all(`SELECT display_name, username FROM users WHERE id IN (${placeholders})`, assigned_user_ids);
        const names = users.map(u => u.display_name || u.username).filter(Boolean);
        if (names.length > 0) {
          resolvedPeople = names.join(', ');
        }
      } catch (e) {
        console.error('Failed to resolve assigned_user_ids:', e);
      }
    }

    await updateWeeklyMenuEntry(id, recipe_id || null, leftover_id || null, has_leftovers || 0, custom_meal || null, servings || null, tags || null, resolvedPeople || null);
    res.json({ message: 'Menu entry updated successfully', id: parseInt(id, 10) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/menu/:day/:mealType - Delete a menu entry by day of week and meal type (used by Family_App_Android)
app.delete('/api/menu/:day/:mealType', authenticate, requirePermission('planner', 'full'), async (req, res) => {
  try {
    const db = await getDb();
    const rawDay = String(req.params.day || '').trim().toLowerCase();
    const rawMeal = String(req.params.mealType || '').trim().toLowerCase();
    const weekStart = req.query.week_start || (req.body && req.body.week_start) || null;
    if (weekStart) {
      await db.run(
        "DELETE FROM weekly_menu WHERE LOWER(day_of_week) = ? AND LOWER(meal_type) = ? AND week_start = ?",
        [rawDay, rawMeal, weekStart]
      );
    } else {
      await db.run(
        "DELETE FROM weekly_menu WHERE LOWER(day_of_week) = ? AND LOWER(meal_type) = ?",
        [rawDay, rawMeal]
      );
    }
    res.json({ message: 'Menu entry deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/menu/:id - Delete a menu entry
app.delete('/api/menu/:id', authenticate, requirePermission('planner', 'full'), async (req, res) => {
  try {
    const { id } = req.params;
    
    // Get entry info first for notification
    let finalDay = '';
    let finalMeal = '';
    let mealName = '';
    try {
      const db = await getDb();
      const existing = await db.get("SELECT * FROM weekly_menu WHERE id = ?", [id]);
      if (existing) {
        finalDay = existing.day_of_week;
        finalMeal = existing.meal_type;
        if (existing.custom_meal) {
          mealName = existing.custom_meal;
        } else if (existing.recipe_id) {
          const recipe = await getRecipeById(existing.recipe_id);
          if (recipe) mealName = recipe.title;
        } else if (existing.leftover_id) {
          const leftover = await db.get("SELECT name FROM leftovers WHERE id = ?", [existing.leftover_id]);
          if (leftover) mealName = `Leftover: ${leftover.name}`;
        }
      }
    } catch (e) {
      console.error("Failed to query deleted entry info:", e);
    }

    await deleteWeeklyMenuEntry(id);

    if (finalDay && finalMeal) {
      try {
        sendNotification(
          'Meal Plan Updated',
          `The meal "${mealName}" has been removed from the plan for ${finalDay} ${finalMeal}.`,
          'Meal Plan Updated'
        );
      } catch (err) {
        console.error('Failed to trigger Meal Plan Updated notification:', err.message);
      }
    }

    res.json({ message: 'Menu entry deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/menu - Clear all menu entries
app.delete('/api/menu', authenticate, requirePermission('planner', 'full'), async (req, res) => {
  try {
    await clearWeeklyMenu(req.query.week_start || (req.body && req.body.week_start) || null);
    try {
      sendNotification(
        'Meal Plan Cleared',
        'The entire weekly meal plan has been cleared.',
        'Meal Plan Updated'
      );
    } catch (err) {
      console.error('Failed to trigger Meal Plan Cleared notification:', err.message);
    }
    res.json({ message: 'Entire weekly menu cleared successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/custom-meals - Get retained custom meals
app.get('/api/custom-meals', authenticate, requirePermission('planner', 'read'), async (req, res) => {
  try {
    const meals = await getCustomMeals();
    res.json(meals);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/tags - Get retained tags
app.get('/api/tags', authenticate, requirePermission('planner', 'read'), async (req, res) => {
  try {
    const tags = await getReusableTags();
    res.json(tags);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- SHOPPING LIST ENDPOINT ---

// Helpers for shopping list merges
function parseAmount(amountStr) {
  if (!amountStr) return 0;
  let str = String(amountStr).trim();
  
  // Convert standard unicode fractions to ascii fractions
  const uniFractions = { '½': '0.5', '⅓': '0.33', '⅔': '0.66', '¼': '0.25', '¾': '0.75' };
  for (const [uni, asc] of Object.entries(uniFractions)) {
    str = str.replace(uni, asc);
  }

  // Handle formats like "1 1/2" or "1-2" (take average or lower bound)
  if (str.includes('-')) {
    str = str.split('-')[0].trim();
  }
  
  if (str.includes('/')) {
    const parts = str.split(/\s+/);
    let val = 0;
    for (const part of parts) {
      if (part.includes('/')) {
        const [num, den] = part.split('/').map(Number);
        if (den) val += num / den;
      } else {
        val += Number(part) || 0;
      }
    }
    return val;
  }
  return Number(str) || 0;
}

function formatAmount(value) {
  if (value % 1 === 0) return String(value);
  const decimals = value % 1;
  const integerPart = Math.floor(value);
  
  let frac = '';
  // Check common fractions
  if (Math.abs(decimals - 0.5) < 0.05) frac = '1/2';
  else if (Math.abs(decimals - 0.25) < 0.05) frac = '1/4';
  else if (Math.abs(decimals - 0.75) < 0.05) frac = '3/4';
  else if (Math.abs(decimals - 0.33) < 0.05) frac = '1/3';
  else if (Math.abs(decimals - 0.66) < 0.05) frac = '2/3';

  if (frac) {
    return integerPart > 0 ? `${integerPart} ${frac}` : frac;
  }
  return value.toFixed(2).replace(/\.?0+$/, '');
}

function categorizeIngredient(name) {
  const nameLower = name.toLowerCase();
  
  const produce = ['onion', 'garlic', 'tomato', 'cilantro', 'spinach', 'lettuce', 'lemon', 'lime', 'potato', 'apple', 'banana', 'ginger', 'pepper', 'carrot', 'basil', 'parsley', 'herb', 'cucumber', 'avocado', 'cabbage', 'broccoli', 'mushroom', 'celery', 'zucchini', 'squash', 'shallot', 'scallion', 'chive', 'rosemary', 'thyme', 'oregano', 'mint', 'berry', 'strawberry', 'blueberry', 'raspberry', 'fruit', 'vegetable', 'greens', 'asparagus', 'kale', 'cilantro'];
  const meat = ['chicken', 'beef', 'pork', 'bacon', 'sausage', 'steak', 'shrimp', 'fish', 'salmon', 'turkey', 'breast', 'thigh', 'ground', 'lamb', 'ham', 'rib', 'meat', 'seafood', 'crab', 'lobster', 'tuna', 'veal', 'venison', 'pepperoni'];
  const dairy = ['milk', 'cheese', 'butter', 'cream', 'yogurt', 'egg', 'sour cream', 'cheddar', 'parmesan', 'mozzarella', 'ricotta', 'ghee', 'half-and-half', 'buttermilk', 'margarine', 'feta', 'provolone'];
  const bakery = ['bread', 'bun', 'roll', 'tortilla', 'pita', 'baguette', 'loaf', 'crust', 'naan', 'wrap'];
  const pantry = ['flour', 'sugar', 'salt', 'pepper', 'oil', 'vinegar', 'sauce', 'rice', 'pasta', 'noodle', 'bean', 'spice', 'powder', 'extract', 'honey', 'maple', 'broth', 'stock', 'can', 'canned', 'soy sauce', 'mayo', 'mustard', 'ketchup', 'vanilla', 'soda', 'yeast', 'cinnamon', 'cumin', 'chili', 'oregano', 'paprika', 'bouillon', 'chickpea', 'lentil', 'nut', 'almond', 'peanut', 'cashew', 'seed', 'dressing', 'syrup', 'tahini', 'cocoa', 'chocolate', 'chips', 'breadcrumbs', 'caper', 'olives', 'jam', 'jelly', 'broth', 'marinade'];
  const frozen = ['frozen', 'ice cream', 'ice', 'waffles', 'veggies'];

  if (meat.some(k => nameLower.includes(k))) return 'Meat & Seafood';
  if (produce.some(k => nameLower.includes(k))) return 'Produce';
  if (dairy.some(k => nameLower.includes(k))) return 'Dairy & Eggs';
  if (bakery.some(k => nameLower.includes(k))) return 'Bakery';
  if (pantry.some(k => nameLower.includes(k))) return 'Pantry';
  if (frozen.some(k => nameLower.includes(k))) return 'Frozen';
  
  return 'Other';
}

// --- SHOPPING LIST ENDPOINTS (MULTIPLE LISTS & PER-USER LIST SHARING) ---

// Verify helper function to check permission/access
async function verifyListAccess(listId, userId, requiredAccess = 'read') {
  const db = await getDb();
  const listInfo = await db.get(`
    SELECT sl.id, sl.name, sl.owner_id,
           CASE WHEN sl.owner_id = ? THEN 'owner'
                ELSE (SELECT permission FROM shopping_list_shares WHERE list_id = ? AND shared_with_user_id = ?)
           END as permission
    FROM shopping_lists sl WHERE sl.id = ?
  `, [userId, listId, userId, listId]);

  if (!listInfo) return { allowed: false, status: 404, error: 'Shopping list not found' };
  
  if (requiredAccess === 'write') {
    if (listInfo.permission === 'owner' || listInfo.permission === 'edit') {
      return { allowed: true, permission: listInfo.permission, ownerId: listInfo.owner_id };
    }
    return { allowed: false, status: 403, error: 'Forbidden: You do not have write access to this list' };
  } else if (requiredAccess === 'owner') {
    if (listInfo.permission === 'owner') {
      return { allowed: true, permission: 'owner', ownerId: listInfo.owner_id };
    }
    return { allowed: false, status: 403, error: 'Forbidden: Only the list owner can perform this action' };
  } else {
    // read access
    if (listInfo.permission) {
      return { allowed: true, permission: listInfo.permission, ownerId: listInfo.owner_id };
    }
    return { allowed: false, status: 403, error: 'Forbidden: You do not have access to this list' };
  }
}

// GET /api/users/list-sharing - Returns list of users to select for sharing (exclude self)
app.get('/api/users/list-sharing', authenticate, async (req, res) => {
  try {
    const users = await getAllUsers();
    const otherUsers = users
      .filter(u => u.id !== req.user.id)
      .map(u => ({ id: u.id, username: u.username }));
    res.json(otherUsers);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/users/assignable - Returns list of all users for assignment in meal planner
app.get('/api/users/assignable', authenticate, async (req, res) => {
  try {
    const users = await getAllUsers();
    const mapped = users.map(u => ({
      id: u.id,
      username: u.username,
      display_name: u.display_name || u.username
    }));
    res.json(mapped);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/shopping-lists - List all accessible shopping lists
app.get('/api/shopping-lists', authenticate, requirePermission('shopping_list', 'read'), async (req, res) => {
  try {
    const lists = await getShoppingListsForUser(req.user.id);
    res.json(lists);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/shopping-lists - Create a new shopping list
app.post('/api/shopping-lists', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Missing or empty list name' });
    }
    const listId = await createShoppingList(name.trim(), req.user.id, req.body.auto_add_inventory ? 1 : 0);
    res.status(201).json({ id: listId, message: 'Shopping list created successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/shopping-lists/:id - Rename or update settings for a shopping list
app.put('/api/shopping-lists/:id', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const { name, auto_add_inventory } = req.body;
    if (name === undefined && auto_add_inventory === undefined) {
      return res.status(400).json({ error: 'Nothing to update' });
    }
    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ error: 'Missing or empty list name' });
    }
    const requiredRole = name !== undefined && auto_add_inventory === undefined ? 'owner' : 'write';
    const access = await verifyListAccess(req.params.id, req.user.id, requiredRole);
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    await renameShoppingList(
      req.params.id,
      name !== undefined ? String(name).trim() : undefined,
      auto_add_inventory !== undefined ? (auto_add_inventory ? 1 : 0) : undefined
    );
    res.json({ message: 'Shopping list updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/shopping-lists/:id - Delete a shopping list (Owner only)
app.delete('/api/shopping-lists/:id', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const access = await verifyListAccess(req.params.id, req.user.id, 'owner');
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    await deleteShoppingList(req.params.id);
    res.json({ message: 'Shopping list deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/shopping-lists/:id - Fetch specific list details (read access)
app.get('/api/shopping-lists/:id', authenticate, requirePermission('shopping_list', 'read'), async (req, res) => {
  try {
    const details = await getShoppingListDetails(req.params.id, req.user.id);
    if (!details) {
      return res.status(404).json({ error: 'Shopping list not found or no access' });
    }
    res.json(details);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/shopping-lists/:id/recipes - Link a recipe and copy ingredients (write access)
app.post('/api/shopping-lists/:id/recipes', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const { recipe_id } = req.body;
    if (!recipe_id) {
      return res.status(400).json({ error: 'Missing recipe_id' });
    }
    const access = await verifyListAccess(req.params.id, req.user.id, 'write');
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    await addRecipeToShoppingList(req.params.id, recipe_id);
    res.json({ message: 'Recipe ingredients added to shopping list successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/shopping-lists/:id/recipes/:recipeId - Remove recipe from shopping list (write access)
app.delete('/api/shopping-lists/:id/recipes/:recipeId', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const access = await verifyListAccess(req.params.id, req.user.id, 'write');
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    await removeRecipeFromShoppingList(req.params.id, req.params.recipeId);
    res.json({ message: 'Recipe ingredients removed from shopping list' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/shopping-lists/:id/items - Add custom manual item (write access)
app.post('/api/shopping-lists/:id/items', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const { name, amount, unit, category, is_checked } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Missing item name' });
    }
    const access = await verifyListAccess(req.params.id, req.user.id, 'write');
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    const itemId = await addCustomShoppingListItem(req.params.id, {
      name: name.trim(),
      amount: amount || '',
      unit: unit || '',
      category: category || 'Other',
      is_checked: is_checked ? 1 : 0
    });
    res.status(201).json({ id: itemId, message: 'Custom item added successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/shopping-lists/:id/items/:itemId - Update custom/copied item (check/edit) (write access)
app.put('/api/shopping-lists/:id/items/:itemId', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const { name, amount, unit, category, is_checked, checked } = req.body;
    const updates = {};
    if (name !== undefined) updates.name = String(name).trim();
    if (amount !== undefined) updates.amount = amount;
    if (unit !== undefined) updates.unit = unit;
    if (category !== undefined) updates.category = category;
    const effectiveChecked = is_checked !== undefined ? (is_checked ? 1 : 0) : (checked !== undefined ? (checked ? 1 : 0) : undefined);
    if (effectiveChecked !== undefined) updates.is_checked = effectiveChecked;

    const db = await getDb();
    const prevItem = await db.get("SELECT * FROM shopping_list_items WHERE id = ?", [req.params.itemId]);
    await updateShoppingListItem(req.params.itemId, updates);

    // Auto-add to inventory on backend if list has auto_add_inventory enabled and item was just checked off
    if (effectiveChecked === 1 && prevItem && prevItem.is_checked === 0) {
      const listRow = await db.get("SELECT auto_add_inventory FROM shopping_lists WHERE id = ?", [req.params.id]);
      if (listRow && Number(listRow.auto_add_inventory) === 1) {
        const itemTitle = updates.name || prevItem.name;
        const existingInv = await db.get("SELECT id FROM inventory WHERE LOWER(title) = LOWER(?) AND date_added = ?", [itemTitle, new Date().toISOString().split('T')[0]]);
        if (!existingInv) {
          await createInventoryItem({
            title: itemTitle,
            category: updates.category || prevItem.category || 'Pantry',
            date_added: new Date().toISOString().split('T')[0],
            size_number: parseFloat(updates.amount ?? prevItem.amount) || 1,
            size_unit: updates.unit || prevItem.unit || 'items'
          });
        }
      }
    }

    return res.json({ message: 'Item updated successfully' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.put('/api/shopping-lists_legacy/:id/items/:itemId', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const { name, amount, unit, category, is_checked } = req.body;
    const access = await verifyListAccess(req.params.id, req.user.id, 'write');
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    const updates = {};
    if (name !== undefined) updates.name = name.trim();
    if (amount !== undefined) updates.amount = amount;
    if (unit !== undefined) updates.unit = unit;
    if (category !== undefined) updates.category = category;
    if (is_checked !== undefined) updates.is_checked = is_checked ? 1 : 0;

    await updateShoppingListItem(req.params.itemId, updates);
    res.json({ message: 'Item updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/shopping-lists/:id/items/:itemId - Delete item from list (write access)
app.delete('/api/shopping-lists/:id/items/:itemId', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const access = await verifyListAccess(req.params.id, req.user.id, 'write');
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    await deleteShoppingListItem(req.params.itemId);
    res.json({ message: 'Item deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/shopping-lists/:id/shares - Share list with another user (Owner only)
app.post('/api/shopping-lists/:id/shares', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const { shared_with_user_id, permission } = req.body;
    if (!shared_with_user_id) {
      return res.status(400).json({ error: 'Missing shared_with_user_id' });
    }
    const access = await verifyListAccess(req.params.id, req.user.id, 'owner');
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    if (parseInt(shared_with_user_id) === req.user.id) {
      return res.status(400).json({ error: 'Cannot share a list with yourself' });
    }
    await shareShoppingList(req.params.id, shared_with_user_id, permission || 'view');
    res.json({ message: 'Shopping list shared successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/shopping-lists/:id/shares/:shareId - Revoke sharing permission (Owner only)
app.delete('/api/shopping-lists/:id/shares/:shareId', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const access = await verifyListAccess(req.params.id, req.user.id, 'owner');
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    await removeShoppingListShare(req.params.id, req.params.shareId);
    res.json({ message: 'Sharing permission revoked successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/shopping-lists/:id/reset - Clear all items and recipes from a list (write access)
app.post('/api/shopping-lists/:id/reset', authenticate, requirePermission('shopping_list', 'full'), async (req, res) => {
  try {
    const access = await verifyListAccess(req.params.id, req.user.id, 'write');
    if (!access.allowed) {
      return res.status(access.status).json({ error: access.error });
    }
    await clearShoppingListItems(req.params.id);
    res.json({ message: 'Shopping list cleared successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- WORD TEMPLATE ENDPOINTS ---

// GET /api/templates - List word templates
app.get('/api/templates', authenticate, async (req, res) => {
  try {
    const templates = await getAllTemplates();
    res.json(templates);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/templates - Upload a word template
app.post('/api/templates', authenticate, requirePermission('recipes', 'full'), upload.single('template'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No template file uploaded' });
    }
    const name = req.body.name || req.file.originalname.replace(/\.[^/.]+$/, '');
    const id = await addTemplate(name, `/templates/${req.file.filename}`, 0);
    res.status(201).json({ id, message: 'Template uploaded successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/templates/:id/default - Set template as default
app.post('/api/templates/:id/default', authenticate, requirePermission('recipes', 'full'), async (req, res) => {
  try {
    const success = await setDefaultTemplate(req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Template not found' });
    }
    res.json({ message: 'Default template set successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/templates/:id - Delete template
app.delete('/api/templates/:id', authenticate, requirePermission('recipes', 'full'), async (req, res) => {
  try {
    const filePath = await deleteTemplate(req.params.id);
    if (!filePath) {
      return res.status(404).json({ error: 'Template not found' });
    }

    // Attempt to delete physical file
    const fullPath = path.join(DATA_DIR, filePath.replace(/^\//, ''));
    if (fs.existsSync(fullPath) && !fullPath.includes('default_template.docx')) {
      fs.unlinkSync(fullPath);
    }
    res.json({ message: 'Template deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/recipes/:id/export - Export recipe to Word Document
app.get('/api/recipes/:id/export', authenticate, requirePermission('recipes', 'read'), async (req, res) => {
  try {
    const recipeId = req.params.id;
    const templateId = req.query.templateId;

    const recipe = await getRecipeById(recipeId);
    if (!recipe) {
      return res.status(404).json({ error: 'Recipe not found' });
    }

    let templateRecord;
    if (templateId) {
      templateRecord = await getTemplateById(templateId);
    } else {
      templateRecord = await getDefaultTemplate();
    }

    if (!templateRecord) {
      return res.status(404).json({ error: 'No document template found.' });
    }

    const templateFullPath = path.join(DATA_DIR, templateRecord.file_path.replace(/^\//, ''));
    if (!fs.existsSync(templateFullPath)) {
      return res.status(404).json({ error: `Template file not found on disk at: ${templateRecord.file_path}` });
    }

    console.log(`Generating DOCX for recipe "${recipe.title}" using template "${templateRecord.name}"`);
    const docBuffer = renderRecipeDocx(templateFullPath, recipe);

    // Set download headers
    const safeTitle = (recipe.title || 'untitled_recipe').replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'untitled_recipe';
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="recipe_${safeTitle}.docx"`);
    res.send(docBuffer);

  } catch (error) {
    console.error('Word export failed:', error);
    res.status(500).json({ error: 'Failed to export Word document: ' + error.message });
  }
});


// --- LEFTOVERS ENDPOINTS ---

app.get('/api/leftovers', authenticate, async (req, res) => {
  try {
    const list = await getAllLeftovers();
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET single leftover
app.get('/api/leftovers/:id', authenticate, async (req, res) => {
  try {
    const leftover = await getLeftoverById(req.params.id);
    if (!leftover) return res.status(404).json({ error: 'Leftover not found' });
    res.json(leftover);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/leftovers', authenticate, requirePermission('planner', 'full'), async (req, res) => {
  try {
    const { name, recipe_id, servings, portions, expiration_date, expiresDate, expires_date } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'Missing leftover name' });
    }
    const finalServings = servings ?? portions ?? 1;
    const finalExp = expiration_date || expiresDate || expires_date || null;
    const id = await createLeftover(name, recipe_id, finalServings, finalExp);
    sendNotification(
      'Meal Added to Leftovers',
      `A new leftover has been recorded: "${name}" with ${finalServings} servings.`,
      'Meal Added to Leftovers'
    );
    return res.status(201).json({ id, message: 'Leftover recorded successfully' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.post('/api/leftovers_legacy', authenticate, requirePermission('planner', 'full'), async (req, res) => {
  try {
    const { name, recipe_id, servings, expiration_date } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'Missing leftover name' });
    }
    const id = await createLeftover(name, recipe_id, servings || 1, expiration_date);
    sendNotification(
      'Meal Added to Leftovers',
      `A new leftover has been recorded: "${name}" with ${servings || 1} servings.`,
      'Meal Added to Leftovers'
    );
    res.status(201).json({ id, message: 'Leftover recorded successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT (update) a leftover
app.put('/api/leftovers/:id', authenticate, requirePermission('planner', 'full'), async (req, res) => {
  try {
    const { name, recipe_id, servings, expiration_date } = req.body;
    const existing = await getLeftoverById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Leftover not found' });
    const updated = await updateLeftover(
      req.params.id,
      name !== undefined ? name : existing.name,
      recipe_id !== undefined ? recipe_id : existing.recipe_id,
      servings !== undefined ? servings : existing.servings,
      expiration_date !== undefined ? expiration_date : existing.expiration_date
    );
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/leftovers/:id', authenticate, requirePermission('planner', 'full'), async (req, res) => {
  try {
    const success = await deleteLeftover(req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Leftover not found' });
    }
    res.json({ message: 'Leftover consumed/deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- INVENTORY ENDPOINTS ---

// GET /api/inventory/lookup-barcode/:barcode - Look up barcode info via server-side APIs to bypass CORS
app.get('/api/inventory/lookup-barcode/:barcode', authenticate, async (req, res) => {
  const { barcode } = req.params;
  
  // 1. Try Open Food Facts
  try {
    const offRes = await fetch(`https://world.openfoodfacts.org/api/v0/product/${barcode}.json`, {
      headers: {
        'User-Agent': 'FamilyCookbookApp/1.0 (Node.js)'
      }
    });
    if (offRes.ok) {
      const offData = await offRes.json();
      if (offData.status === 1 && offData.product) {
        const prod = offData.product;
        const name = prod.product_name || prod.product_name_en || '';
        const brand = prod.brands ? prod.brands.split(',')[0].trim() : '';
        const displayName = brand ? `${brand} ${name}` : name;
        
        let mappedCategory = 'Other';
        const catText = ((prod.categories || '') + ' ' + (prod.categories_tags || []).join(' ')).toLowerCase();
        if (catText.includes('produce') || catText.includes('fruit') || catText.includes('vegetable')) {
          mappedCategory = 'Produce';
        } else if (catText.includes('meat') || catText.includes('seafood') || catText.includes('fish') || catText.includes('poultry') || catText.includes('beef') || catText.includes('chicken') || catText.includes('pork')) {
          mappedCategory = 'Meat & Seafood';
        } else if (catText.includes('dairy') || catText.includes('egg') || catText.includes('cheese') || catText.includes('milk') || catText.includes('yogurt')) {
          mappedCategory = 'Dairy & Eggs';
        } else if (catText.includes('bakery') || catText.includes('bread') || catText.includes('cake') || catText.includes('pastry')) {
          mappedCategory = 'Bakery';
        } else if (catText.includes('frozen') || catText.includes('ice cream')) {
          mappedCategory = 'Frozen';
        } else if (catText.includes('pantry') || catText.includes('groceries') || catText.includes('snack') || catText.includes('beverage') || catText.includes('sauce') || catText.includes('condiment') || catText.includes('canned') || catText.includes('cereal') || catText.includes('pasta') || catText.includes('spice')) {
          mappedCategory = 'Pantry';
        }

        let sizeNumVal = '';
        let sizeUnitVal = '';
        const quantityStr = prod.quantity || '';
        if (quantityStr) {
          const match = quantityStr.trim().match(/^([\d.,]+)\s*(.*)$/);
          if (match) {
            sizeNumVal = match[1].replace(',', '.');
            sizeUnitVal = match[2];
          }
        }

        return res.json({
          source: 'openfoodfacts',
          title: displayName || barcode,
          category: mappedCategory,
          size_number: sizeNumVal,
          size_unit: sizeUnitVal
        });
      }
    }
  } catch (err) {
    console.error("Open Food Facts lookup failed in backend:", err.message);
  }

  // 2. Try UPCitemdb
  try {
    const upcRes = await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${barcode}`);
    if (upcRes.ok) {
      const upcData = await upcRes.json();
      if (upcData.code === 'OK' && upcData.items && upcData.items.length > 0) {
        const item = upcData.items[0];
        const name = item.title || '';
        const brand = item.brand || '';
        const displayName = brand && !name.toLowerCase().includes(brand.toLowerCase()) 
          ? `${brand} ${name}` 
          : name;

        let mappedCategory = 'Other';
        const catText = (item.category || '').toLowerCase();
        if (catText.includes('produce') || catText.includes('fruit') || catText.includes('vegetable')) {
          mappedCategory = 'Produce';
        } else if (catText.includes('meat') || catText.includes('seafood') || catText.includes('fish') || catText.includes('poultry') || catText.includes('beef') || catText.includes('chicken') || catText.includes('pork')) {
          mappedCategory = 'Meat & Seafood';
        } else if (catText.includes('dairy') || catText.includes('egg') || catText.includes('cheese') || catText.includes('milk') || catText.includes('yogurt')) {
          mappedCategory = 'Dairy & Eggs';
        } else if (catText.includes('bakery') || catText.includes('bread') || catText.includes('cake') || catText.includes('pastry')) {
          mappedCategory = 'Bakery';
        } else if (catText.includes('frozen') || catText.includes('ice cream')) {
          mappedCategory = 'Frozen';
        } else if (catText.includes('pantry') || catText.includes('groceries') || catText.includes('snack') || catText.includes('beverage') || catText.includes('sauce') || catText.includes('condiment') || catText.includes('canned') || catText.includes('cereal') || catText.includes('pasta') || catText.includes('spice')) {
          mappedCategory = 'Pantry';
        }

        let sizeNumVal = '';
        let sizeUnitVal = '';
        const titleQuantityMatch = (displayName + ' ' + (item.description || '')).match(/([\d.,]+)\s*(oz|ounce|lbs|pound|g|gram|kg|kilogram|ml|liter|l|pack|ct|count)/i);
        if (titleQuantityMatch) {
          sizeNumVal = titleQuantityMatch[1].replace(',', '.');
          sizeUnitVal = titleQuantityMatch[2].toLowerCase();
        }

        return res.json({
          source: 'upcitemdb',
          title: displayName || barcode,
          category: mappedCategory,
          size_number: sizeNumVal,
          size_unit: sizeUnitVal
        });
      }
    }
  } catch (err) {
    console.error("UPCitemdb lookup failed in backend:", err.message);
  }

  // Not found in either, return 404
  res.status(404).json({ error: 'Product not found' });
});

// GET /api/inventory - Retrieve all inventory items
app.get('/api/inventory', authenticate, async (req, res) => {
  try {
    const list = await getAllInventory();
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/inventory/:id - Retrieve single inventory item
app.get('/api/inventory/:id', authenticate, async (req, res) => {
  try {
    const item = await getInventoryItemById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Inventory item not found' });
    res.json(item);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/inventory - Add a new inventory item
app.post('/api/inventory', authenticate, async (req, res) => {
  try {
    const id = await createInventoryItem(req.body || {});
    return res.status(201).json({ id, message: 'Inventory item created successfully' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.post('/api/inventory_legacy', authenticate, async (req, res) => {
  try {
    const { title, category, date_added, expiration_date, percentage_used, size_number, size_unit } = req.body;
    if (!title || !category || !date_added) {
      return res.status(400).json({ error: 'Missing title, category, or date_added' });
    }
    const id = await createInventoryItem({
      title,
      category,
      date_added,
      expiration_date,
      percentage_used,
      size_number,
      size_unit
    });
    res.status(201).json({ id, message: 'Inventory item created successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/inventory/:id - Update an inventory item
const handleUpdateInventoryEndpoint = async (req, res) => {
  try {
    const success = await updateInventoryItem(req.params.id, req.body || {});
    if (!success) {
      return res.status(404).json({ error: 'Inventory item not found or no changes made' });
    }
    return res.json({ id: Number(req.params.id), message: 'Inventory item updated successfully' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};
app.put('/api/inventory/:id', authenticate, handleUpdateInventoryEndpoint);
app.patch('/api/inventory/:id', authenticate, handleUpdateInventoryEndpoint);
app.put('/api/inventory_legacy/:id', authenticate, async (req, res) => {
  try {
    const { title, category, date_added, expiration_date, percentage_used, size_number, size_unit } = req.body;
    const success = await updateInventoryItem(req.params.id, {
      title,
      category,
      date_added,
      expiration_date,
      percentage_used,
      size_number,
      size_unit
    });
    if (!success) {
      return res.status(404).json({ error: 'Inventory item not found or no changes made' });
    }
    res.json({ message: 'Inventory item updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/inventory/:id - Delete an inventory item
app.delete('/api/inventory/:id', authenticate, async (req, res) => {
  try {
    const success = await deleteInventoryItem(req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Inventory item not found' });
    }
    res.json({ message: 'Inventory item deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/inventory/bulk-delete - Bulk delete inventory items
app.post('/api/inventory/bulk-delete', authenticate, async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'No inventory item IDs provided' });
    }
    const count = await deleteInventoryItemsBulk(ids);
    res.json({ message: `Successfully deleted ${count} inventory items.` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/inventory/bulk-update - Bulk update inventory items
app.post('/api/inventory/bulk-update', authenticate, async (req, res) => {
  try {
    const { ids, updates } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0 || !updates) {
      return res.status(400).json({ error: 'Missing ids or updates' });
    }
    const count = await updateInventoryItemsBulk(ids, updates);
    res.json({ message: `Successfully updated ${count} inventory items.` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================================================
// --- LIBRARY / BOOK API ENDPOINTS ---
// ============================================================================

function getLocalDateString(utcDateStr, timezone) {
  const date = new Date(utcDateStr);
  try {
    const dtf = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    return dtf.format(date);
  } catch (e) {
    return utcDateStr.substring(0, 10);
  }
}

// GET /api/books - Search, sort and filter library catalogue
app.get('/api/books', authenticate, async (req, res) => {
  try {
    const search = req.query.q || '';
    const tag = req.query.tag || '';
    const status = req.query.status || 'library'; // library, archived, all
    const books = await getAllBooks(search, tag, status);
    res.json(books);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/books/recent - Recently added books
app.get('/api/books/recent', authenticate, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 4;
    const books = await getRecentBooks(limit);
    res.json(books);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/books/:id - Details of a book
app.get('/api/books/:id', authenticate, async (req, res) => {
  try {
    const book = await getBookById(req.params.id);
    if (!book) {
      return res.status(404).json({ error: 'Book not found' });
    }
    res.json(book);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/books - Add book manually
app.post('/api/books', authenticate, upload.single('cover'), async (req, res) => {
  try {
    const bookData = JSON.parse(req.body.book);
    if (req.file) {
      bookData.cover_url = `/uploads/${req.file.filename}`;
    }
    bookData.added_by = req.user.id;
    const id = await createBook(bookData);
    sendNotification('Book Added', `A new book has been added to the library: "${bookData.title}" by ${bookData.author || 'Unknown'}.`, 'Book Added');
    res.status(201).json({ id, message: 'Book created successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/books/:id - Update book details
app.put('/api/books/:id', authenticate, upload.single('cover'), async (req, res) => {
  try {
    const bookData = JSON.parse(req.body.book);
    if (req.file) {
      bookData.cover_url = `/uploads/${req.file.filename}`;
    }
    await updateBook(req.params.id, bookData);
    res.json({ message: 'Book updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/books/:id - Delete book
app.delete('/api/books/:id', authenticate, async (req, res) => {
  try {
    const book = await getBookById(req.params.id);
    if (book && book.cover_url && book.cover_url.startsWith('/uploads/')) {
      const fullPath = path.join(DATA_DIR, book.cover_url.replace(/^\//, ''));
      if (fs.existsSync(fullPath)) {
        try { fs.unlinkSync(fullPath); } catch (e) {}
      }
    }
    const success = await deleteBook(req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Book not found' });
    }
    if (book) {
      sendNotification('Book Deleted', `The book "${book.title}" was deleted.`, 'Book Deleted');
    }
    res.json({ message: 'Book deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/books/isbn-lookup - Fetch details by ISBN
app.post('/api/books/isbn-lookup', authenticate, async (req, res) => {
  try {
    const { isbn } = req.body;
    if (!isbn) {
      return res.status(400).json({ error: 'Missing ISBN' });
    }
    const cleanIsbn = isbn.replace(/[^0-9X]/gi, '');
    if (!cleanIsbn) {
      return res.status(400).json({ error: 'Invalid ISBN format' });
    }

    const settings = await getSettings();
    let bookDetails = null;

    const sanitizeBook = (details) => {
      if (!details || !details.title) return null;
      return {
        isbn: cleanIsbn,
        title: details.title.trim(),
        author: (details.author || '').trim(),
        publisher: (details.publisher || '').trim(),
        published_date: (details.published_date || '').trim(),
        description: (details.description || '').trim(),
        cover_url: (details.cover_url || '').trim(),
        total_pages: parseInt(details.total_pages, 10) || 0
      };
    };

    // Provider 1: Google Books API (Supports optional API key)
    if (!bookDetails) {
      try {
        console.log(`[ISBN Lookup] Querying Google Books API for ISBN: ${cleanIsbn}`);
        const googleKey = (settings.google_books_api_key || '').trim();
        const googleUrl = `https://www.googleapis.com/books/v1/volumes?q=isbn:${cleanIsbn}${googleKey ? `&key=${googleKey}` : ''}`;
        const response = await fetch(googleUrl);
        if (response.ok) {
          const data = await response.json();
          if (data && data.items && data.items.length > 0) {
            const v = data.items[0].volumeInfo || {};
            const cover = v.imageLinks?.thumbnail || v.imageLinks?.smallThumbnail || v.imageLinks?.large || '';
            const secureCover = cover ? cover.replace(/^http:\/\//i, 'https://') : '';
            bookDetails = sanitizeBook({
              title: v.title,
              author: Array.isArray(v.authors) ? v.authors.join(', ') : (v.authors || ''),
              publisher: v.publisher || '',
              published_date: v.publishedDate || '',
              description: v.description || '',
              cover_url: secureCover,
              total_pages: v.pageCount || 0
            });
            if (bookDetails) {
              console.log(`[ISBN Lookup] Found via Google Books: "${bookDetails.title}"`);
            }
          }
        }
      } catch (e) {
        console.error('[ISBN Lookup] Google Books error:', e.message);
      }
    }

    // Provider 2: ISBNdb API (if isbndb_api_key configured in settings)
    if (!bookDetails && settings.isbndb_api_key && settings.isbndb_api_key.trim()) {
      try {
        console.log(`[ISBN Lookup] Querying ISBNdb API for ISBN: ${cleanIsbn}`);
        const response = await fetch(`https://api.isbndb.com/book/${cleanIsbn}`, {
          headers: {
            'Authorization': settings.isbndb_api_key.trim(),
            'Accept': 'application/json'
          }
        });
        if (response.ok) {
          const data = await response.json();
          const b = data.book || data;
          if (b && (b.title || b.title_long)) {
            bookDetails = sanitizeBook({
              title: b.title || b.title_long,
              author: Array.isArray(b.authors) ? b.authors.join(', ') : (b.authors || ''),
              publisher: b.publisher || '',
              published_date: b.date_published || b.publish_date || '',
              description: b.synopsis || b.overview || '',
              cover_url: b.image || '',
              total_pages: b.pages || 0
            });
            if (bookDetails) {
              console.log(`[ISBN Lookup] Found via ISBNdb: "${bookDetails.title}"`);
            }
          }
        }
      } catch (e) {
        console.error('[ISBN Lookup] ISBNdb error:', e.message);
      }
    }

    // Provider 3: Open Library Data API
    if (!bookDetails) {
      try {
        console.log(`[ISBN Lookup] Querying Open Library Data API for ISBN: ${cleanIsbn}`);
        const response = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${cleanIsbn}&format=json&jscmd=data`);
        if (response.ok) {
          const data = await response.json();
          const bibKey = `ISBN:${cleanIsbn}`;
          if (data && data[bibKey]) {
            const b = data[bibKey];
            bookDetails = sanitizeBook({
              title: b.title,
              author: Array.isArray(b.authors) ? b.authors.map(a => a.name).join(', ') : '',
              publisher: Array.isArray(b.publishers) ? b.publishers.map(p => p.name).join(', ') : '',
              published_date: b.publish_date || '',
              description: typeof b.notes === 'string' ? b.notes : (b.notes?.value || ''),
              cover_url: b.cover ? (b.cover.large || b.cover.medium || b.cover.small || '') : '',
              total_pages: b.number_of_pages || 0
            });
            if (bookDetails) {
              console.log(`[ISBN Lookup] Found via Open Library Data API: "${bookDetails.title}"`);
            }
          }
        }
      } catch (e) {
        console.error('[ISBN Lookup] Open Library Data API error:', e.message);
      }
    }

    // Provider 4: Open Library ISBN JSON API
    if (!bookDetails) {
      try {
        console.log(`[ISBN Lookup] Querying Open Library ISBN JSON API for ISBN: ${cleanIsbn}`);
        const response = await fetch(`https://openlibrary.org/isbn/${cleanIsbn}.json`);
        if (response.ok) {
          const b = await response.json();
          let authorName = '';
          if (b.authors && b.authors.length > 0) {
            const authorKey = b.authors[0].key || b.authors[0].author?.key;
            if (authorKey) {
              try {
                const authorRes = await fetch(`https://openlibrary.org${authorKey}.json`);
                if (authorRes.ok) {
                  const authorData = await authorRes.json();
                  authorName = authorData.name || '';
                }
              } catch (ae) {}
            }
          }

          bookDetails = sanitizeBook({
            title: b.title,
            author: authorName,
            publisher: Array.isArray(b.publishers) ? b.publishers.join(', ') : '',
            published_date: b.publish_date || '',
            description: b.description ? (typeof b.description === 'string' ? b.description : b.description.value) : '',
            cover_url: b.covers && b.covers.length > 0 ? `https://covers.openlibrary.org/b/id/${b.covers[0]}-L.jpg` : '',
            total_pages: b.number_of_pages || 0
          });
          if (bookDetails) {
            console.log(`[ISBN Lookup] Found via Open Library ISBN API: "${bookDetails.title}"`);
          }
        }
      } catch (e) {
        console.error('[ISBN Lookup] Open Library ISBN JSON API error:', e.message);
      }
    }

    // Provider 5: Open Library Search API
    if (!bookDetails) {
      try {
        console.log(`[ISBN Lookup] Querying Open Library Search API for ISBN: ${cleanIsbn}`);
        const response = await fetch(`https://openlibrary.org/search.json?isbn=${cleanIsbn}`);
        if (response.ok) {
          const searchData = await response.json();
          if (searchData && searchData.docs && searchData.docs.length > 0) {
            const doc = searchData.docs[0];
            const author = Array.isArray(doc.author_name) ? doc.author_name.join(', ') : (doc.author_name || '');
            const publisher = Array.isArray(doc.publisher) ? doc.publisher[0] : (doc.publisher || '');
            const coverUrl = doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : '';
            bookDetails = sanitizeBook({
              title: doc.title,
              author,
              publisher,
              published_date: doc.first_publish_year ? String(doc.first_publish_year) : (Array.isArray(doc.publish_date) ? doc.publish_date[0] : ''),
              description: '',
              cover_url: coverUrl,
              total_pages: doc.number_of_pages_median || 0
            });
            if (bookDetails) {
              console.log(`[ISBN Lookup] Found via Open Library Search API: "${bookDetails.title}"`);
            }
          }
        }
      } catch (e) {
        console.error('[ISBN Lookup] Open Library Search API error:', e.message);
      }
    }

    if (!bookDetails) {
      return res.status(404).json({ error: 'Book details not found across any lookup service (Google Books, ISBNdb, Open Library) for this ISBN. You can still enter details manually.' });
    }

    res.json(bookDetails);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/books/bulk-delete
app.post('/api/books/bulk-delete', authenticate, async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'No IDs provided' });
    }
    
    // Clean up files first
    for (const id of ids) {
      const book = await getBookById(id);
      if (book && book.cover_url && book.cover_url.startsWith('/uploads/')) {
        const fullPath = path.join(DATA_DIR, book.cover_url.replace(/^\//, ''));
        if (fs.existsSync(fullPath)) {
          try { fs.unlinkSync(fullPath); } catch (e) {}
        }
      }
    }

    const count = await bulkDeleteBooks(ids);
    sendNotification('Book Deleted', `Bulk deleted ${count} books from the library.`, 'Book Deleted');
    res.json({ message: `Successfully deleted ${count} books.` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/books/bulk-archive
app.post('/api/books/bulk-archive', authenticate, async (req, res) => {
  try {
    const { ids, archive } = req.body; // archive = true/false
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'No IDs provided' });
    }
    const status = archive ? 'archived' : 'library';
    const count = await bulkArchiveBooks(ids, status);
    res.json({ message: `Successfully ${archive ? 'archived' : 'unarchived'} ${count} books.` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/books/bulk-tag
app.post('/api/books/bulk-tag', authenticate, async (req, res) => {
  try {
    const { ids, tags, action } = req.body; // action = 'add' / 'remove' / 'set'
    if (!ids || !Array.isArray(ids) || ids.length === 0 || tags === undefined) {
      return res.status(400).json({ error: 'Missing ids or tags parameter' });
    }
    const count = await bulkTagBooks(ids, tags, action || 'add');
    res.json({ message: `Successfully updated tags for ${count} books.` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- READING LIST ENDPOINTS ---

// GET /api/reading-lists - Get user's reading lists
app.get('/api/reading-lists', authenticate, async (req, res) => {
  try {
    const lists = await getReadingListsForUser(req.user.id);
    res.json(lists);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/reading-lists - Create a new reading list
app.post('/api/reading-lists', authenticate, async (req, res) => {
  try {
    const { name, description, is_public } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }
    const id = await createReadingList(req.user.id, name.trim(), description || '', is_public);
    res.status(201).json({ id, message: 'Reading list created successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/reading-lists/:id - Update reading list details
app.put('/api/reading-lists/:id', authenticate, async (req, res) => {
  try {
    const { name, description, is_public } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }
    // Verify ownership
    const list = await getReadingListById(req.params.id);
    if (!list || list.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied' });
    }
    await updateReadingList(req.params.id, name.trim(), description || '', is_public);
    res.json({ message: 'Reading list updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/reading-lists/:id - Delete a reading list
app.delete('/api/reading-lists/:id', authenticate, async (req, res) => {
  try {
    const list = await getReadingListById(req.params.id);
    if (!list || list.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied' });
    }
    await deleteReadingList(req.params.id);
    res.json({ message: 'Reading list deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/reading-lists/share/:token - Public view of shared list (NO auth required)
app.get('/api/reading-lists/share/:token', async (req, res) => {
  try {
    const result = await getSharedReadingList(req.params.token);
    if (!result) {
      return res.status(404).json({ error: 'Shared reading list not found or is private' });
    }
    
    // Get user's display name or username
    const db = await getDb();
    const listOwner = await db.get('SELECT username, display_name FROM users WHERE id = ?', [result.list.user_id]);
    result.owner_name = listOwner ? (listOwner.display_name || listOwner.username) : 'Unknown User';
    
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/reading-list - Get items of a reading list
app.get('/api/reading-list', authenticate, async (req, res) => {
  try {
    const listId = req.query.reading_list_id;
    if (listId) {
      const list = await getReadingListById(listId);
      if (!list || (list.user_id !== req.user.id && list.is_public !== 1)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const items = await getReadingListItems(listId);
      return res.json(items);
    }
    
    // Fallback: Get first list or create a default one
    const userLists = await getReadingListsForUser(req.user.id);
    let targetListId;
    if (userLists.length === 0) {
      targetListId = await createReadingList(req.user.id, 'My Reading List', 'My default reading list.', 0);
    } else {
      const sorted = [...userLists].sort((a, b) => a.id - b.id);
      targetListId = sorted[0].id;
    }
    const items = await getReadingListItems(targetListId);
    res.json(items);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/reading-list - Add item to reading list
app.post('/api/reading-list', authenticate, async (req, res) => {
  try {
    const { book_id, manualBook, reading_list_id } = req.body;
    if (!book_id && !manualBook) {
      return res.status(400).json({ error: 'Missing book details' });
    }
    
    let targetListId = reading_list_id;
    if (!targetListId) {
      const userLists = await getReadingListsForUser(req.user.id);
      if (userLists.length === 0) {
        targetListId = await createReadingList(req.user.id, 'My Reading List', 'My default reading list.', 0);
      } else {
        const sorted = [...userLists].sort((a, b) => a.id - b.id);
        targetListId = sorted[0].id;
      }
    } else {
      const list = await getReadingListById(targetListId);
      if (!list || list.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }
    
    const id = await addBookToReadingList(req.user.id, book_id, manualBook, targetListId);
    res.status(201).json({ id, message: 'Added to reading list successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/reading-list/:id - Remove item from reading list
app.delete('/api/reading-list/:id', authenticate, async (req, res) => {
  try {
    const success = await removeBookFromReadingList(req.user.id, req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Item not found in reading list' });
    }
    res.json({ message: 'Removed from reading list successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/reading-list/recommendation - Get random recommendation from list
app.get('/api/reading-list/recommendation', authenticate, async (req, res) => {
  try {
    const userLists = await getReadingListsForUser(req.user.id);
    let recommendation = null;
    
    for (const list of userLists) {
      const items = await getReadingListItems(list.id);
      if (items.length > 0) {
        const randomIndex = Math.floor(Math.random() * items.length);
        const rec = items[randomIndex];
        if (rec.book_id) {
          const detail = await getBookById(rec.book_id);
          if (detail) {
            recommendation = { 
              ...rec, 
              description: detail.description, 
              publisher: detail.publisher, 
              published_date: detail.published_date 
            };
            break;
          }
        }
        recommendation = rec;
        break;
      }
    }
    
    if (!recommendation) {
      return res.status(404).json({ error: 'Reading list is empty. Add some books first!' });
    }
    res.json(recommendation);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- DID NOT FINISH (DNF) ENDPOINTS ---

// GET /api/reading-log/dnf - Get paused books
app.get('/api/reading-log/dnf', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const dnfList = await db.all(`
      SELECT d.*, b.cover_url as lib_cover_url, rl.cover_url as list_cover_url
      FROM dnf_books d
      LEFT JOIN books b ON d.book_id = b.id
      LEFT JOIN reading_list rl ON d.reading_list_id = rl.id
      WHERE d.user_id = ?
      ORDER BY d.created_at DESC
    `, [req.user.id]);
    
    for (const item of dnfList) {
      let latestLog = null;
      if (item.book_id) {
        latestLog = await db.get('SELECT progress_percent FROM reading_log WHERE user_id = ? AND book_id = ? ORDER BY entry_date DESC, id DESC LIMIT 1', [req.user.id, item.book_id]);
      } else if (item.reading_list_id) {
        latestLog = await db.get('SELECT progress_percent FROM reading_log WHERE user_id = ? AND reading_list_id = ? ORDER BY entry_date DESC, id DESC LIMIT 1', [req.user.id, item.reading_list_id]);
      } else {
        latestLog = await db.get('SELECT progress_percent FROM reading_log WHERE user_id = ? AND book_title = ? AND book_id IS NULL AND reading_list_id IS NULL ORDER BY entry_date DESC, id DESC LIMIT 1', [req.user.id, item.book_title]);
      }
      item.latest_progress = latestLog ? latestLog.progress_percent : 0;
    }
    
    res.json(dnfList);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/reading-log/dnf - Mark a book as DNF
app.post('/api/reading-log/dnf', authenticate, async (req, res) => {
  try {
    const { book_id, reading_list_id, book_title, book_author, reason } = req.body;
    const db = await getDb();
    
    if (!book_title) {
      return res.status(400).json({ error: 'Book title is required' });
    }
    
    let existing = null;
    if (book_id) {
      existing = await db.get('SELECT id FROM dnf_books WHERE user_id = ? AND book_id = ?', [req.user.id, book_id]);
    } else if (reading_list_id) {
      existing = await db.get('SELECT id FROM dnf_books WHERE user_id = ? AND reading_list_id = ?', [req.user.id, reading_list_id]);
    } else {
      existing = await db.get('SELECT id FROM dnf_books WHERE user_id = ? AND book_title = ? AND book_id IS NULL AND reading_list_id IS NULL', [req.user.id, book_title]);
    }
    
    if (existing) {
      await db.run('UPDATE dnf_books SET reason = ?, created_at = CURRENT_TIMESTAMP WHERE id = ?', [reason || null, existing.id]);
      return res.json({ id: existing.id, message: 'Updated DNF reason' });
    }
    
    const result = await db.run(`
      INSERT INTO dnf_books (user_id, book_id, reading_list_id, book_title, book_author, reason)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [
      req.user.id,
      book_id || null,
      reading_list_id || null,
      book_title,
      book_author || null,
      reason || null
    ]);
    res.status(201).json({ id: result.lastID, message: 'Book marked as Did Not Finish' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/reading-log/dnf/:id - Resume reading (remove DNF)
app.delete('/api/reading-log/dnf/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const result = await db.run('DELETE FROM dnf_books WHERE user_id = ? AND id = ?', [req.user.id, req.params.id]);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'DNF entry not found' });
    }
    res.json({ message: 'Resumed book successfully (removed from DNF)' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- READING LOG ENDPOINTS ---

// GET /api/reading-log
app.get('/api/reading-log', authenticate, async (req, res) => {
  try {
    const logs = await getReadingLogsForUser(req.user.id);
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/reading-log/summary
app.get('/api/reading-log/summary', authenticate, async (req, res) => {
  try {
    const summary = await getBooksLogSummaryForUser(req.user.id);
    res.json(summary);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/reading-log
app.post('/api/reading-log', authenticate, async (req, res) => {
  try {
    const entryData = req.body;
    if (!entryData.book_title && !entryData.book_id && !entryData.reading_list_id) {
      return res.status(400).json({ error: 'Missing book association or title' });
    }

    const db = await getDb();
    const userId = req.user.id;
    const bookId = entryData.book_id || null;
    const bookTitle = entryData.book_title || 'a book';

    let startedBefore = false;
    let completedBefore = false;

    if (bookId) {
      const priorProgress = await db.all(
        'SELECT progress_percent FROM reading_log WHERE user_id = ? AND book_id = ?',
        [userId, bookId]
      );
      startedBefore = priorProgress.some(p => p.progress_percent > 0);
      completedBefore = priorProgress.some(p => p.progress_percent >= 100);
    } else {
      const priorProgress = await db.all(
        'SELECT progress_percent FROM reading_log WHERE user_id = ? AND book_title = ?',
        [userId, bookTitle]
      );
      startedBefore = priorProgress.some(p => p.progress_percent > 0);
      completedBefore = priorProgress.some(p => p.progress_percent >= 100);
    }

    const id = await createReadingLogEntry(userId, entryData);

    sendNotification('Log Entry Added', `A new journal entry was added for: "${bookTitle}" (${entryData.progress_percent || 0}% read).`, 'Log Entry Added');

    const currentProgress = entryData.progress_percent !== undefined ? Number(entryData.progress_percent) : 0;
    if (currentProgress > 0 && !startedBefore) {
      sendNotification('Book Started', `You started reading "${bookTitle}".`, 'Book Started');
    }

    if (currentProgress >= 100 && !completedBefore) {
      sendNotification('Book Completed', `You completed reading "${bookTitle}"!`, 'Book Completed');
    }

    res.status(201).json({ id, message: 'Log entry added successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/reading-log/:id
app.delete('/api/reading-log/:id', authenticate, async (req, res) => {
  try {
    const success = await deleteReadingLogEntry(req.user.id, req.params.id);
    if (!success) {
      return res.status(404).json({ error: 'Log entry not found' });
    }
    res.json({ message: 'Log entry deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/streak
app.get('/api/streak', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const logs = await db.all(
      'SELECT entry_date FROM reading_log WHERE user_id = ? ORDER BY entry_date DESC',
      [req.user.id]
    );

    if (logs.length === 0) {
      return res.json({ streak: 0 });
    }

    const timezone = req.user.timezone || 'US/New_York';
    
    // Get unique local date strings in descending order
    const localDatesSet = new Set();
    logs.forEach(l => {
      localDatesSet.add(getLocalDateString(l.entry_date, timezone));
    });

    const localDates = Array.from(localDatesSet);

    // Get today and yesterday in user's local timezone
    const now = new Date();
    const todayStr = getLocalDateString(now.toISOString(), timezone);
    
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = getLocalDateString(yesterday.toISOString(), timezone);

    // If neither today nor yesterday has a reading log entry, streak is 0
    if (!localDates.includes(todayStr) && !localDates.includes(yesterdayStr)) {
      return res.json({ streak: 0 });
    }

    // Compute streak
    let streak = 0;
    let checkDate = null;

    for (let i = 0; i < localDates.length; i++) {
      const dateStr = localDates[i];
      if (i === 0) {
        streak = 1;
        checkDate = new Date(dateStr + 'T12:00:00');
        continue;
      }

      // Check if this date is exactly 1 day prior to the checkDate
      const nextExpected = new Date(checkDate);
      nextExpected.setDate(nextExpected.getDate() - 1);
      const nextExpectedStr = getLocalDateString(nextExpected.toISOString(), timezone);

      if (dateStr === nextExpectedStr) {
        streak += 1;
        checkDate = new Date(dateStr + 'T12:00:00');
      } else {
        break;
      }
    }

    res.json({ streak });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/books/:id/comments
app.get('/api/books/:id/comments', authenticate, async (req, res) => {
  try {
    const comments = await getBookComments(req.params.id);
    res.json(comments);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/books/:id/comments
app.post('/api/books/:id/comments', authenticate, async (req, res) => {
  try {
    const { comment } = req.body;
    if (!comment || !comment.trim()) {
      return res.status(400).json({ error: 'Comment content is required' });
    }
    const id = await addBookComment(req.params.id, req.user.id, comment.trim());
    res.status(201).json({ id, message: 'Comment posted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/books/:id/comments/:commentId
app.delete('/api/books/:id/comments/:commentId', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const comment = await db.get('SELECT user_id FROM book_comments WHERE id = ?', [req.params.commentId]);
    if (!comment) {
      return res.status(404).json({ error: 'Comment not found' });
    }
    if (comment.user_id !== req.user.id && req.user.role_name !== 'Administrator') {
      return res.status(403).json({ error: 'Permission denied' });
    }
    await db.run('DELETE FROM book_comments WHERE id = ?', [req.params.commentId]);
    res.json({ message: 'Comment deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/users/list
app.get('/api/users/list', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const users = await db.all('SELECT id, username, display_name FROM users ORDER BY username ASC');
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/books/:id/recommend
app.post('/api/books/:id/recommend', authenticate, async (req, res) => {
  try {
    const { to_user_id, notes } = req.body;
    if (!to_user_id) {
      return res.status(400).json({ error: 'Target user ID is required' });
    }
    const id = await addBookRecommendation(req.params.id, req.user.id, to_user_id, notes);
    res.status(201).json({ id, message: 'Book recommended successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/recommendations
app.get('/api/recommendations', authenticate, async (req, res) => {
  try {
    const recs = await getRecommendationsForUser(req.user.id);
    res.json(recs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/recommendations/:id
app.delete('/api/recommendations/:id', authenticate, async (req, res) => {
  try {
    const success = await deleteRecommendation(req.params.id, req.user.id);
    if (!success) {
      return res.status(404).json({ error: 'Recommendation not found or access denied' });
    }
    res.json({ message: 'Recommendation deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Helper to fetch from external integrations
async function fetchFromIntegration(appType, endpoint) {
  const db = await getDb();
  const settings = await getSettings();
  let baseUrl = '';
  let apiKey = '';

  if (appType === 'mtg') {
    baseUrl = settings.mtg_url;
    apiKey = settings.mtg_key;
  } else if (appType === 'library') {
    baseUrl = settings.library_url;
    apiKey = settings.library_key;
  }

  // Self-reference defaults for consolidated app
  if (!baseUrl || !baseUrl.trim()) {
    baseUrl = `http://127.0.0.1:${process.env.PORT || 8282}`;
  }
  if (!apiKey || !apiKey.trim()) {
    const keyRow = await db.get("SELECT value FROM settings WHERE key = 'api_key'");
    apiKey = keyRow ? keyRow.value : '';
    if (!apiKey) {
      // Auto-generate general api_key if missing
      const newKey = crypto.randomBytes(32).toString('hex');
      await saveSettings({ api_key: newKey });
      apiKey = newKey;
    }
  }

  // Build full URL
  const trimmedBase = baseUrl.trim().replace(/\/$/, '');
  const url = `${trimmedBase}${endpoint}`;

  console.log(`[Integration Proxy] Fetching from ${appType}: ${url}`);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey.trim(),
        'Accept': 'application/json'
      }
    });

    if (!response.ok) {
      const text = await response.text();
      console.error(`[Integration Proxy] Error status ${response.status} from ${appType}: ${text}`);
      const errMsg = `Integration App returned status ${response.status}: ${text}`;
      await sendNotification('Integration API Error', errMsg, 'Integration Error');
      throw new Error(errMsg);
    }

    return await response.json();
  } catch (error) {
    console.error(`[Integration Proxy] Failed to connect to ${appType}:`, error.message);
    const errMsg = `Failed to connect to ${appType} App: ${error.message}`;
    await sendNotification('Integration API Error', errMsg, 'Integration Error');
    throw new Error(errMsg);
  }
}

let weatherCache = {
  data: null,
  timestamp: 0,
  location: null,
  unit: null
};

async function fetchWeather(location, unit) {
  // 1. Geocode location/zip
  const geocodeUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&language=en&format=json`;
  const geoRes = await fetch(geocodeUrl);
  if (!geoRes.ok) {
    throw new Error('Failed to geocode location');
  }
  const geoData = await geoRes.json();
  if (!geoData.results || geoData.results.length === 0) {
    throw new Error(`Location not found: ${location}`);
  }
  const { latitude, longitude, name, admin1, country } = geoData.results[0];
  const locationName = `${name}${admin1 ? `, ${admin1}` : ''} (${country})`;

  // 2. Fetch weather forecast
  const tempUnitParam = unit === 'celsius' ? '' : '&temperature_unit=fahrenheit';
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true&hourly=temperature_2m,weathercode&daily=weathercode,temperature_2m_max,temperature_2m_min&timezone=auto${tempUnitParam}`;
  
  const weatherRes = await fetch(weatherUrl);
  if (!weatherRes.ok) {
    throw new Error('Failed to fetch weather forecast');
  }
  const weatherData = await weatherRes.json();
  return {
    locationName,
    latitude,
    longitude,
    current: weatherData.current_weather,
    hourly: weatherData.hourly,
    daily: weatherData.daily,
    unit: unit || 'fahrenheit'
  };
}

async function getCachedWeather(location, unit) {
  const now = Date.now();
  const cacheDuration = 10 * 60 * 1000; // 10 minutes
  
  if (weatherCache.data && 
      weatherCache.location === location && 
      weatherCache.unit === unit && 
      (now - weatherCache.timestamp) < cacheDuration) {
    return weatherCache.data;
  }
  
  const data = await fetchWeather(location, unit);
  weatherCache = {
    data,
    timestamp: now,
    location,
    unit
  };
  return data;
}

// Map widget requests to integration endpoints
async function getWidgetData(widget, userId) {
  const config = widget.config ? (typeof widget.config === 'string' ? JSON.parse(widget.config) : widget.config) : {};
  const limit = config.limit || 5;

  switch (widget.type) {
    case 'cookbook_leftovers':
      return await getAllLeftovers();
    case 'cookbook_menu':
    case 'cookbook_menu_3day':
    case 'cookbook_menu_5day':
      return await getWeeklyMenu();
    case 'cookbook_recent':
      return await getRecentRecipes(limit);
    case 'cookbook_shopping':
      return await getShoppingListsForUser(userId);
      
    case 'library_recent':
      return await getRecentBooks(limit);
    case 'library_summary':
      return userId ? await getBooksLogSummaryForUser(userId) : { total_books: 0, total_pages: 0, logs: [] };
    case 'library_reading_list':
      return userId ? await getReadingListForUser(userId) : [];
      
    case 'home_tasks': {
      const todayStr = new Date().toISOString().split('T')[0];
      return await getAllTasks(userId, { exclude_hidden_from_dashboard: true }, todayStr);
    }
    case 'home_calendar':
      return await getUnifiedUpcomingEventsList(userId);
    case 'calendar_daily':
    case 'calendar_weekly':
    case 'calendar_monthly':
    case 'calendar_month_grid':
    case 'calendar_agenda':
      return await getCalendarFullData(userId);
    case 'home_subscriptions': {
      const db = await getDb();
      const subs = await db.all("SELECT * FROM subscriptions ORDER BY next_billing_date ASC");
      const user = userId ? await getUserById(userId) : null;
      const userTz = user?.timezone || 'America/New_York';
      const todayStr = getTzTodayStr(userTz);
      for (let sub of subs) {
        if (sub.next_billing_date < todayStr && sub.active === 1) {
          let newDate = sub.next_billing_date;
          while (newDate < todayStr) {
            newDate = getNextBillingDate(newDate, sub.billing_cycle);
          }
          await db.run("UPDATE subscriptions SET next_billing_date = ? WHERE id = ?", [newDate, sub.id]);
          sub.next_billing_date = newDate;
        }
      }
      return subs.map(sub => ({
        ...sub,
        due_in_days: getDaysRemaining(sub.next_billing_date, userTz)
      }));
    }
    case 'home_bills':
    case 'home_recurring_bills': {
      const db = await getDb();
      const bills = await db.all("SELECT * FROM recurring_bills ORDER BY next_billing_date ASC");
      const user = userId ? await getUserById(userId) : null;
      const userTz = user?.timezone || 'America/New_York';
      const todayStr = getTzTodayStr(userTz);
      for (let bill of bills) {
        if (bill.next_billing_date < todayStr && bill.active === 1) {
          let newDate = bill.next_billing_date;
          while (newDate < todayStr) {
            newDate = getNextBillingDate(newDate, bill.billing_cycle);
          }
          await db.run("UPDATE recurring_bills SET next_billing_date = ? WHERE id = ?", [newDate, bill.id]);
          bill.next_billing_date = newDate;
        }
      }
      return bills.map(bill => ({
        ...bill,
        due_in_days: getDaysRemaining(bill.next_billing_date, userTz)
      }));
    }
      
    case 'clock':
      return { serverTime: new Date().toISOString() };
    case 'text':
      return { text: config.text || '' };
    case 'weather_current':
    case 'weather_hourly':
    case 'weather_daily':
    case 'weather_combo': {
      const settings = await getSettings();
      const weatherLoc = settings.weather_location || '10001';
      const weatherUnit = settings.weather_unit || 'fahrenheit';
      return await getCachedWeather(weatherLoc, weatherUnit);
    }
    default:
      throw new Error(`Invalid widget type: ${widget.type}`);
  }
}

// --- DASHBOARDS MANAGEMENT ENDPOINTS ---

app.get('/api/dashboards', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const dashboards = await db.all(`
      SELECT d.*, COUNT(w.id) as widget_count 
      FROM dashboards d 
      LEFT JOIN dashboard_widgets w ON d.id = w.dashboard_id 
      GROUP BY d.id 
      ORDER BY d.is_default DESC, d.name ASC
    `);
    res.json(dashboards);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/dashboards', authenticate, async (req, res) => {
  try {
    const { name, clone_from_id } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Dashboard name is required' });
    }
    const db = await getDb();
    const id = 'dash_' + Date.now();
    await db.run(
      'INSERT INTO dashboards (id, name, is_default) VALUES (?, ?, 0)',
      [id, name.trim()]
    );

    // If cloning from an existing dashboard, duplicate its widgets
    if (clone_from_id) {
      const sourceWidgets = await db.all('SELECT * FROM dashboard_widgets WHERE dashboard_id = ?', [clone_from_id]);
      for (const w of sourceWidgets) {
        const newWidgetId = 'w_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        await db.run(
          'INSERT INTO dashboard_widgets (id, dashboard_id, type, x, y, w, h, config) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [newWidgetId, id, w.type, w.x, w.y, w.w, w.h, w.config]
        );
      }
    }

    res.status(201).json({ id, name: name.trim(), message: 'Dashboard created successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/dashboards/:id', authenticate, async (req, res) => {
  try {
    const { name, is_default } = req.body;
    const db = await getDb();
    const dashboard = await db.get('SELECT * FROM dashboards WHERE id = ?', [req.params.id]);
    if (!dashboard) {
      return res.status(404).json({ error: 'Dashboard not found' });
    }

    if (name !== undefined) {
      await db.run('UPDATE dashboards SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [name.trim(), req.params.id]);
    }

    if (is_default === 1 || is_default === true) {
      await db.run('UPDATE dashboards SET is_default = 0');
      await db.run('UPDATE dashboards SET is_default = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [req.params.id]);
    }

    res.json({ message: 'Dashboard updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/dashboards/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const totalCount = await db.get('SELECT COUNT(*) as count FROM dashboards');
    if (totalCount.count <= 1) {
      return res.status(400).json({ error: 'Cannot delete the only remaining dashboard' });
    }

    const dashboard = await db.get('SELECT * FROM dashboards WHERE id = ?', [req.params.id]);
    if (!dashboard) {
      return res.status(404).json({ error: 'Dashboard not found' });
    }

    // If deleting default, assign default to another dashboard
    if (dashboard.is_default) {
      const nextDash = await db.get('SELECT id FROM dashboards WHERE id != ? LIMIT 1', [req.params.id]);
      if (nextDash) {
        await db.run('UPDATE dashboards SET is_default = 1 WHERE id = ?', [nextDash.id]);
      }
    }

    await db.run('DELETE FROM dashboard_widgets WHERE dashboard_id = ?', [req.params.id]);
    await db.run('DELETE FROM dashboard_shares WHERE dashboard_id = ?', [req.params.id]);
    await db.run('DELETE FROM dashboards WHERE id = ?', [req.params.id]);

    res.json({ message: 'Dashboard deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- DASHBOARD WIDGETS ENDPOINTS ---

app.get('/api/dashboard/widgets', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const dashboardId = req.query.dashboard_id || 'default';
    const rows = await db.all('SELECT * FROM dashboard_widgets WHERE dashboard_id = ?', [dashboardId]);
    const widgets = rows.map(r => ({
      ...r,
      config: r.config ? JSON.parse(r.config) : {}
    }));
    res.json(widgets);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/dashboard/widgets', authenticate, async (req, res) => {
  try {
    const { id, dashboard_id, type, x, y, w, h, config } = req.body;
    if (!id || !type) {
      return res.status(400).json({ error: 'Missing widget ID or type' });
    }
    const targetDashboardId = dashboard_id || 'default';
    const db = await getDb();
    await db.run(
      'INSERT INTO dashboard_widgets (id, dashboard_id, type, x, y, w, h, config) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, targetDashboardId, type, Number(x || 0), Number(y || 0), Number(w || 2), Number(h || 2), JSON.stringify(config || {})]
    );
    res.status(201).json({ id, message: 'Widget added successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/dashboard/widgets/layout', authenticate, async (req, res) => {
  try {
    const items = Array.isArray(req.body) ? req.body : (Array.isArray(req.body.layout) ? req.body.layout : []);
    if (!Array.isArray(items)) {
      return res.status(400).json({ error: 'Layout data must be an array' });
    }
    const db = await getDb();
    await db.run('BEGIN TRANSACTION');
    for (const w of items) {
      await db.run(
        'UPDATE dashboard_widgets SET x = ?, y = ?, w = ?, h = ? WHERE id = ?',
        [Number(w.x), Number(w.y), Number(w.w), Number(w.h), w.id]
      );
    }
    await db.run('COMMIT');
    res.json({ message: 'Widgets layout updated successfully' });
  } catch (error) {
    try {
      const db = await getDb();
      await db.run('ROLLBACK');
    } catch (e) {}
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/dashboard/widgets/:id', authenticate, async (req, res) => {
  try {
    const { type, x, y, w, h, config } = req.body;
    const db = await getDb();
    const widget = await db.get('SELECT * FROM dashboard_widgets WHERE id = ?', [req.params.id]);
    if (!widget) {
      return res.status(404).json({ error: 'Widget not found' });
    }

    const updates = [];
    const values = [];

    if (type !== undefined) { updates.push('type = ?'); values.push(type); }
    if (x !== undefined) { updates.push('x = ?'); values.push(Number(x)); }
    if (y !== undefined) { updates.push('y = ?'); values.push(Number(y)); }
    if (w !== undefined) { updates.push('w = ?'); values.push(Number(w)); }
    if (h !== undefined) { updates.push('h = ?'); values.push(Number(h)); }
    if (config !== undefined) { updates.push('config = ?'); values.push(JSON.stringify(config)); }

    if (updates.length > 0) {
      values.push(req.params.id);
      await db.run(`UPDATE dashboard_widgets SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    res.json({ message: 'Widget updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/dashboard/widgets/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const result = await db.run('DELETE FROM dashboard_widgets WHERE id = ?', [req.params.id]);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Widget not found' });
    }
    res.json({ message: 'Widget deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/dashboard/widget-data/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const widget = await db.get('SELECT * FROM dashboard_widgets WHERE id = ?', [req.params.id]);
    if (!widget) {
      return res.status(404).json({ error: 'Widget not found' });
    }
    const data = await getWidgetData(widget, req.user.id);
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- DASHBOARD PUBLIC SHARES MANAGEMENT ---

app.get('/api/dashboard/shares', authenticate, requirePermission('settings_general', 'read'), async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.all(`
      SELECT s.*, d.name as dashboard_name 
      FROM dashboard_shares s 
      LEFT JOIN dashboards d ON s.dashboard_id = d.id 
      ORDER BY s.created_at DESC
    `);
    const shares = rows.map(r => ({
      ...r,
      rotation_dashboards: r.rotation_dashboards ? JSON.parse(r.rotation_dashboards) : []
    }));
    res.json(shares);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function sanitizeShareToken(str) {
  if (!str || typeof str !== 'string') return null;
  const cleaned = str.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return cleaned.length >= 2 ? cleaned : null;
}

function generateShortShareToken() {
  return 'd-' + crypto.randomBytes(3).toString('hex');
}

app.post('/api/dashboard/shares', authenticate, requirePermission('settings_general', 'full'), async (req, res) => {
  try {
    const { name, target_type, dashboard_id, rotation_interval, rotation_dashboards, custom_token } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Share link name is required' });
    }
    const db = await getDb();
    
    let token = '';
    if (custom_token && typeof custom_token === 'string' && custom_token.trim()) {
      const sanitized = sanitizeShareToken(custom_token);
      if (!sanitized) {
        return res.status(400).json({ error: 'Custom short code must be at least 2 alphanumeric characters, hyphens, or underscores' });
      }
      const existing = await db.get('SELECT id FROM dashboard_shares WHERE token = ?', [sanitized]);
      if (existing) {
        return res.status(400).json({ error: `Short code "${sanitized}" is already in use. Please choose another.` });
      }
      token = sanitized;
    } else {
      let unique = false;
      while (!unique) {
        token = generateShortShareToken();
        const existing = await db.get('SELECT id FROM dashboard_shares WHERE token = ?', [token]);
        if (!existing) unique = true;
      }
    }

    const id = 'share_' + Date.now();
    
    await db.run(
      `INSERT INTO dashboard_shares (id, name, token, target_type, dashboard_id, rotation_interval, rotation_dashboards, active) 
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        id,
        name.trim(),
        token,
        target_type === 'rotation' ? 'rotation' : 'single',
        target_type === 'rotation' ? null : (dashboard_id || 'default'),
        Number(rotation_interval || 30),
        rotation_dashboards ? JSON.stringify(rotation_dashboards) : null
      ]
    );

    res.status(201).json({ id, token, message: 'Share link created successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/dashboard/shares/:id', authenticate, requirePermission('settings_general', 'full'), async (req, res) => {
  try {
    const { name, target_type, dashboard_id, rotation_interval, rotation_dashboards, active, token } = req.body;
    const db = await getDb();
    const share = await db.get('SELECT * FROM dashboard_shares WHERE id = ?', [req.params.id]);
    if (!share) {
      return res.status(404).json({ error: 'Share link not found' });
    }

    const updates = [];
    const values = [];

    if (name !== undefined) { updates.push('name = ?'); values.push(name.trim()); }
    if (target_type !== undefined) { updates.push('target_type = ?'); values.push(target_type); }
    if (dashboard_id !== undefined) { updates.push('dashboard_id = ?'); values.push(dashboard_id); }
    if (rotation_interval !== undefined) { updates.push('rotation_interval = ?'); values.push(Number(rotation_interval)); }
    if (rotation_dashboards !== undefined) { updates.push('rotation_dashboards = ?'); values.push(JSON.stringify(rotation_dashboards)); }
    if (active !== undefined) { updates.push('active = ?'); values.push(active ? 1 : 0); }
    if (token !== undefined) {
      let finalToken = '';
      if (token && typeof token === 'string' && token.trim()) {
        const sanitized = sanitizeShareToken(token);
        if (!sanitized) {
          return res.status(400).json({ error: 'Custom short code must be at least 2 alphanumeric characters, hyphens, or underscores' });
        }
        if (sanitized !== share.token) {
          const existing = await db.get('SELECT id FROM dashboard_shares WHERE token = ? AND id != ?', [sanitized, req.params.id]);
          if (existing) {
            return res.status(400).json({ error: `Short code "${sanitized}" is already in use. Please choose another.` });
          }
        }
        finalToken = sanitized;
      } else {
        let unique = false;
        while (!unique) {
          finalToken = generateShortShareToken();
          const existing = await db.get('SELECT id FROM dashboard_shares WHERE token = ? AND id != ?', [finalToken, req.params.id]);
          if (!existing) unique = true;
        }
      }
      updates.push('token = ?');
      values.push(finalToken);
    }

    if (updates.length > 0) {
      values.push(req.params.id);
      await db.run(`UPDATE dashboard_shares SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    res.json({ message: 'Share link updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/dashboard/shares/:id', authenticate, requirePermission('settings_general', 'full'), async (req, res) => {
  try {
    const db = await getDb();
    const result = await db.run('DELETE FROM dashboard_shares WHERE id = ?', [req.params.id]);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Share link not found' });
    }
    res.json({ message: 'Share link deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function resolveSharedDashboardOrTvToken(db, settings, rawToken) {
  if (!rawToken) return null;

  // 1. Check if token matches a paired Android TV device (by share_token or device_code)
  const tvDevice = await db.get(
    "SELECT * FROM tv_devices WHERE (share_token = ? OR UPPER(device_code) = UPPER(?)) AND status = 'paired'",
    [rawToken, rawToken]
  );

  if (tvDevice) {
    await db.run('UPDATE tv_devices SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?', [tvDevice.id]);
    if (tvDevice.share_id) {
      const linkedShare = await db.get('SELECT * FROM dashboard_shares WHERE id = ? AND active = 1', [tvDevice.share_id]);
      if (linkedShare) return linkedShare;
    }
    return {
      name: tvDevice.device_name || 'Android TV',
      target_type: tvDevice.target_type || 'single',
      dashboard_id: tvDevice.dashboard_id || 'default',
      rotation_interval: tvDevice.rotation_interval || parseInt(settings.dashboard_rotation_interval, 10) || 30,
      rotation_dashboards: tvDevice.rotation_dashboards || settings.dashboard_rotation_dashboards || '["default"]'
    };
  }

  // 2. Check in dashboard_shares table
  let share = await db.get('SELECT * FROM dashboard_shares WHERE token = ? AND active = 1', [rawToken]);
  if (share) {
    await db.run("UPDATE tv_devices SET last_seen_at = CURRENT_TIMESTAMP WHERE share_token = ? AND status = 'paired'", [rawToken]);
    return share;
  }

  return null;
}

app.get('/api/dashboard/shared/:token', async (req, res) => {
  try {
    const db = await getDb();
    const settings = await getSettings();

    // Check in dashboard_shares table
    let share = await resolveSharedDashboardOrTvToken(db, settings, req.params.token);
    
    // Fallback to legacy single settings token if matching
    if (!share && settings.dashboard_share_token && settings.dashboard_share_token === req.params.token) {
      const rotEnabled = settings.dashboard_rotation_enabled === 'true';
      share = {
        name: 'Main Dashboard',
        target_type: rotEnabled ? 'rotation' : 'single',
        dashboard_id: 'default',
        rotation_interval: parseInt(settings.dashboard_rotation_interval, 10) || 30,
        rotation_dashboards: settings.dashboard_rotation_dashboards || '["default"]'
      };
    }

    if (!share) {
      return res.status(401).json({ error: 'Invalid or expired dashboard share token' });
    }

    const adminUser = await db.get("SELECT timezone FROM users WHERE role_id = (SELECT id FROM roles WHERE name = 'Administrator' LIMIT 1) LIMIT 1");
    const timezone = adminUser?.timezone || 'America/New_York';

    const baseResponse = {
      appName: settings.app_name || 'Dashboard App',
      brandingIcon: settings.branding_icon || '📊',
      brandingLogo: settings.branding_logo || '',
      dashboard_refresh_interval: settings.dashboard_refresh_interval || 'disabled',
      dashboard_bg_type: settings.dashboard_bg_type || 'theme',
      dashboard_bg_value: settings.dashboard_bg_value || '',
      dashboard_bg_unsplash_keywords: settings.dashboard_bg_unsplash_keywords || '',
      dashboard_card_opacity: settings.dashboard_card_opacity !== undefined ? settings.dashboard_card_opacity : '75',
      dashboard_card_blur: settings.dashboard_card_blur !== undefined ? settings.dashboard_card_blur : '8',
      weather_location: settings.weather_location || '10001',
      weather_unit: settings.weather_unit || 'fahrenheit',
      timezone,
      share_name: share.name,
      target_type: share.target_type
    };

    if (share.target_type === 'rotation') {
      let dashIds = [];
      if (share.rotation_dashboards) {
        try {
          dashIds = JSON.parse(share.rotation_dashboards);
        } catch (e) {}
      }
      
      if (!dashIds || dashIds.length === 0) {
        try {
          dashIds = JSON.parse(settings.dashboard_rotation_dashboards || '["default"]');
        } catch (e) {
          dashIds = ['default'];
        }
      }

      const allDashboards = await db.all('SELECT * FROM dashboards');
      const filteredDashboards = allDashboards.filter(d => dashIds.includes(d.id));
      const rotationList = (filteredDashboards.length > 0 ? filteredDashboards : allDashboards);

      const rotationData = [];
      for (const d of rotationList) {
        const rows = await db.all('SELECT * FROM dashboard_widgets WHERE dashboard_id = ?', [d.id]);
        rotationData.push({
          id: d.id,
          name: d.name,
          widgets: rows.map(r => ({
            ...r,
            config: r.config ? JSON.parse(r.config) : {}
          }))
        });
      }

      return res.json({
        ...baseResponse,
        rotation_interval: share.rotation_interval || parseInt(settings.dashboard_rotation_interval, 10) || 30,
        dashboards: rotationData
      });
    } else {
      const targetDashId = share.dashboard_id || 'default';
      const targetDash = await db.get('SELECT * FROM dashboards WHERE id = ?', [targetDashId]) || { id: 'default', name: 'Main Dashboard' };
      const rows = await db.all('SELECT * FROM dashboard_widgets WHERE dashboard_id = ?', [targetDash.id]);
      const widgets = rows.map(r => ({
        ...r,
        config: r.config ? JSON.parse(r.config) : {}
      }));

      return res.json({
        ...baseResponse,
        dashboard_id: targetDash.id,
        dashboard_name: targetDash.name,
        widgets
      });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/dashboard/shared-widget-data/:token/:id', async (req, res) => {
  try {
    const db = await getDb();
    const settings = await getSettings();

    let share = await resolveSharedDashboardOrTvToken(db, settings, req.params.token);
    if (!share && settings.dashboard_share_token && settings.dashboard_share_token === req.params.token) {
      share = { target_type: 'single', dashboard_id: 'default' };
    }

    if (!share) {
      return res.status(401).json({ error: 'Invalid or expired dashboard share token' });



    }

    const widget = await db.get('SELECT * FROM dashboard_widgets WHERE id = ?', [req.params.id]);
    if (!widget) {
      return res.status(404).json({ error: 'Widget not found' });
    }
    const data = await getWidgetData(widget, null);
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- ANDROID TV COMPANION & SCREENSAVER PAIRING ENDPOINTS ---

// Health/Discovery probe for Android TV DiscoveryManager HEAD/GET checks
app.head('/api/tv/request-code', (req, res) => {
  res.status(200).end();
});

app.get('/api/tv/request-code', async (req, res) => {
  try {
    const settings = await getSettings();
    res.json({
      ok: true,
      server_name: settings.app_name || 'Family Hub',
      branding_icon: settings.branding_icon || '🏠'
    });
  } catch (error) {
    res.status(200).json({ ok: true, server_name: 'Family Hub' });
  }
});

// TV App requests a new 6-character device pairing code
app.post('/api/tv/request-code', async (req, res) => {
  try {
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || req.ip;
    const { device_name } = req.body || {};
    const result = await createTvDeviceCode(clientIp, device_name || 'Android TV');
    const settings = await getSettings();
    res.json({
      success: true,
      device_code: result.device_code,
      expires_at: result.expires_at,
      expires_in_seconds: result.expires_in_seconds,
      server_name: settings.app_name || 'Family Hub',
      branding_icon: settings.branding_icon || '🏠'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// TV App polls pairing status every few seconds
app.get('/api/tv/poll/:code', async (req, res) => {
  try {
    const status = await getTvDeviceStatus(req.params.code);
    if (status.status === 'paired') {
      const settings = await getSettings();
      await pingTvDevice(req.params.code);
      return res.json({
        ...status,
        appName: settings.app_name || 'Family Hub',
        brandingIcon: settings.branding_icon || '🏠'
      });
    }
    res.json(status);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// TV App keepalive ping
app.post('/api/tv/ping', async (req, res) => {
  try {
    const { code, id } = req.body || {};
    let statusInfo = null;
    if (code || id) {
      statusInfo = await pingTvDevice(code || id);
    }
    res.json({ ok: true, ...(statusInfo || {}) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Web UI: List all registered/pending TV devices
app.get('/api/tv/devices', authenticate, async (req, res) => {
  try {
    const devices = await getTvDevices();
    res.json(devices);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Web UI: Pair a TV code with a shared dashboard or rotation
app.post('/api/tv/pair', authenticate, async (req, res) => {
  try {
    const { device_code, share_id, device_name, target_type, dashboard_id, rotation_interval, rotation_dashboards } = req.body || {};
    if (!device_code || !device_code.trim()) {
      return res.status(400).json({ error: 'Device pairing code is required' });
    }

    const device = await pairTvDevice(device_code.trim(), {
      shareId: share_id || null,
      deviceName: device_name ? device_name.trim() : null,
      targetType: target_type || 'single',
      dashboardId: dashboard_id || 'default',
      rotationInterval: Number(rotation_interval || 30),
      rotationDashboards: rotation_dashboards || null
    });

    res.json({
      success: true,
      message: `Successfully connected ${device.device_name}!`,
      device
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Web UI: Update TV device settings (rename or change linked dashboard)
app.put('/api/tv/devices/:id', authenticate, async (req, res) => {
  try {
    const device = await updateTvDevice(req.params.id, req.body);
    if (!device) {
      return res.status(404).json({ error: 'Device not found' });
    }
    res.json({ success: true, device });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Web UI: Unlink/delete a TV device
app.delete('/api/tv/devices/:id', authenticate, async (req, res) => {
  try {
    await deleteTvDevice(req.params.id);
    res.json({ success: true, message: 'TV device unlinked successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/weather - Get today's weather forecast
app.get('/api/weather', authenticate, async (req, res) => {
  try {
    const settings = await getSettings();
    const weatherLoc = settings.weather_location || '10001';
    const weatherUnit = settings.weather_unit || 'fahrenheit';
    const weather = await getCachedWeather(weatherLoc, weatherUnit);
    res.json(weather);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/dashboard/background/unsplash', async (req, res) => {
  try {
    const settings = await getSettings();
    const unsplashKey = settings.unsplash_key;
    const keywords = req.query.keywords || '';

    if (!unsplashKey || !unsplashKey.trim()) {
      return res.json({ 
        url: `https://images.unsplash.com/featured/1920x1080?sig=${req.query.sig || Date.now()}&${encodeURIComponent(keywords)}`,
        attribution: {
          photographerName: 'Unsplash Community',
          photographerUrl: 'https://unsplash.com?utm_source=dashboard_app&utm_medium=referral',
          photoUrl: 'https://unsplash.com?utm_source=dashboard_app&utm_medium=referral'
        }
      });
    }

    const query = keywords ? `&query=${encodeURIComponent(keywords)}` : '';
    const url = `https://api.unsplash.com/photos/random?orientation=landscape${query}`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Client-ID ${unsplashKey.trim()}`,
        'Accept-Version': 'v1'
      }
    });

    if (!response.ok) {
      const text = await response.text();
      const errMsg = `Unsplash API returned status ${response.status}: ${text}`;
      await sendNotification('Unsplash API Error', errMsg, 'Integration Error');
      throw new Error(errMsg);
    }

    const data = await response.json();
    const imageUrl = data.urls?.regular || data.urls?.full;
    
    if (data.links?.download_location) {
      try {
        await fetch(data.links.download_location, {
          method: 'GET',
          headers: {
            'Authorization': `Client-ID ${unsplashKey.trim()}`,
            'Accept-Version': 'v1'
          }
        });
      } catch (dlErr) {
        console.error('[Unsplash Integration] Failed to trigger download location:', dlErr.message);
      }
    }

    const photographerUrl = data.user?.links?.html
      ? `${data.user.links.html}?utm_source=dashboard_app&utm_medium=referral`
      : 'https://unsplash.com?utm_source=dashboard_app&utm_medium=referral';
    const photoUrl = data.links?.html
      ? `${data.links.html}?utm_source=dashboard_app&utm_medium=referral`
      : 'https://unsplash.com?utm_source=dashboard_app&utm_medium=referral';

    res.json({ 
      url: imageUrl,
      attribution: {
        photographerName: data.user?.name || data.user?.username || 'Unsplash Photographer',
        photographerUrl: photographerUrl,
        photoUrl: photoUrl
      }
    });
  } catch (error) {
    console.error('[Unsplash Integration] Error:', error.message);
    await sendNotification('Unsplash API Error', `Unsplash integration error: ${error.message}`, 'Integration Error');
    const keywords = req.query.keywords || '';
    res.json({ 
      url: `https://images.unsplash.com/featured/1920x1080?sig=${req.query.sig || Date.now()}&${encodeURIComponent(keywords)}`,
      attribution: {
        photographerName: 'Unsplash Community',
        photographerUrl: 'https://unsplash.com?utm_source=dashboard_app&utm_medium=referral',
        photoUrl: 'https://unsplash.com?utm_source=dashboard_app&utm_medium=referral'
      },
      error: error.message
    });
  }
});

app.get('/api/unsplash/search', authenticate, async (req, res) => {
  try {
    const settings = await getSettings();
    const unsplashKey = settings.unsplash_key;
    const query = req.query.query || 'nature';

    if (!unsplashKey || !unsplashKey.trim()) {
      const mockImages = Array.from({ length: 9 }).map((_, i) => ({
        id: `mock-${i}`,
        urls: {
          regular: `https://images.unsplash.com/featured/800x600?sig=${i}&q=${encodeURIComponent(query)}`,
          thumb: `https://images.unsplash.com/featured/200x150?sig=${i}&q=${encodeURIComponent(query)}`
        },
        user: {
          name: 'Unsplash Community',
          links: { html: 'https://unsplash.com' }
        },
        links: { html: 'https://unsplash.com' }
      }));
      return res.json({ results: mockImages });
    }

    const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&orientation=landscape&per_page=12`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Client-ID ${unsplashKey.trim()}`,
        'Accept-Version': 'v1'
      }
    });

    if (!response.ok) {
      const text = await response.text();
      return res.status(response.status).json({ error: `Unsplash API error: ${text}` });
    }

    const data = await response.json();
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- HOUSEKEEPING ENDPOINTS ---

function getNextWeeklyOccurrence(currentDate, daysStr) {
  const targetDays = daysStr.split(',').map(Number).filter(n => !isNaN(n));
  if (targetDays.length === 0) {
    const d = new Date(currentDate);
    d.setDate(d.getDate() + 7);
    return d;
  }
  let bestDate = null;
  for (let i = 1; i <= 7; i++) {
    const nextDate = new Date(currentDate);
    nextDate.setDate(nextDate.getDate() + i);
    if (targetDays.includes(nextDate.getDay())) {
      bestDate = nextDate;
      break;
    }
  }
  return bestDate || new Date(currentDate.getTime() + 7 * 24 * 60 * 60 * 1000);
}

function getNextYearlyOccurrence(currentDate, monthsStr) {
  const targetMonths = monthsStr.split(',').map(Number).filter(n => !isNaN(n));
  if (targetMonths.length === 0) {
    const d = new Date(currentDate);
    d.setFullYear(d.getFullYear() + 1);
    return d;
  }
  let bestDate = null;
  for (let i = 1; i <= 12; i++) {
    const nextDate = new Date(currentDate);
    nextDate.setMonth(nextDate.getMonth() + i);
    if (targetMonths.includes(nextDate.getMonth())) {
      bestDate = nextDate;
      break;
    }
  }
  return bestDate || new Date(currentDate.getFullYear() + 1, currentDate.getMonth(), currentDate.getDate());
}

function calculateNextDueDate(currentDueDateStr, interval, reoccurrenceDays, reoccurrenceMonths) {
  if (!currentDueDateStr) return new Date().toISOString().split('T')[0];
  const date = new Date(currentDueDateStr + 'T12:00:00');
  switch (interval.toLowerCase()) {
    case 'daily':
      date.setDate(date.getDate() + 1);
      break;
    case 'weekly':
      if (reoccurrenceDays) {
        return getNextWeeklyOccurrence(date, reoccurrenceDays).toISOString().split('T')[0];
      }
      date.setDate(date.getDate() + 7);
      break;
    case 'bi-weekly':
      date.setDate(date.getDate() + 14);
      break;
    case 'monthly':
      date.setMonth(date.getMonth() + 1);
      break;
    case 'yearly':
      if (reoccurrenceMonths) {
        return getNextYearlyOccurrence(date, reoccurrenceMonths).toISOString().split('T')[0];
      }
      date.setFullYear(date.getFullYear() + 1);
      break;
    default:
      break;
  }
  return date.toISOString().split('T')[0];
}

// GET /api/housekeeping/tasks
app.get('/api/housekeeping/tasks', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const tasks = await db.all(`
      SELECT t.*, u.username as assigned_username, u.display_name as assigned_display_name
      FROM housekeeping_tasks t
      LEFT JOIN users u ON t.assigned_to_user_id = u.id
      ORDER BY t.due_date ASC, t.title ASC
    `);
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/housekeeping/tasks
app.post('/api/housekeeping/tasks', authenticate, async (req, res) => {
  try {
    const { title, description, due_date, reoccurrence, reoccurrence_days, reoccurrence_months, assigned_to_user_id } = req.body;
    if (!title || !title.trim() || !due_date) {
      return res.status(400).json({ error: 'Title and due date are required' });
    }
    const db = await getDb();
    const result = await db.run(`
      INSERT INTO housekeeping_tasks (title, description, due_date, reoccurrence, reoccurrence_days, reoccurrence_months, assigned_to_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [title.trim(), description, due_date, reoccurrence || 'none', reoccurrence_days || null, reoccurrence_months || null, assigned_to_user_id || null]);
    res.status(201).json({ id: result.lastID, message: 'Housekeeping task created successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/housekeeping/tasks/:id
app.put('/api/housekeeping/tasks/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const existing = await db.get('SELECT * FROM housekeeping_tasks WHERE id = ?', [req.params.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Housekeeping task not found' });
    }
    const { title, description, due_date, reoccurrence, reoccurrence_days, reoccurrence_months, assigned_to_user_id, status } = req.body;
    const finalTitle = title !== undefined && String(title).trim() ? String(title).trim() : existing.title;
    const finalDue = due_date || existing.due_date || new Date().toISOString().split('T')[0];
    await db.run(`
      UPDATE housekeeping_tasks
      SET title = ?, description = ?, due_date = ?, reoccurrence = ?, reoccurrence_days = ?, reoccurrence_months = ?, assigned_to_user_id = ?, status = ?
      WHERE id = ?
    `, [
      finalTitle,
      description !== undefined ? description : existing.description,
      finalDue,
      reoccurrence !== undefined ? (reoccurrence || 'none') : (existing.reoccurrence || 'none'),
      reoccurrence_days !== undefined ? (reoccurrence_days || null) : existing.reoccurrence_days,
      reoccurrence_months !== undefined ? (reoccurrence_months || null) : existing.reoccurrence_months,
      assigned_to_user_id !== undefined ? (assigned_to_user_id || null) : existing.assigned_to_user_id,
      status !== undefined ? status : (existing.status || 'pending'),
      req.params.id
    ]);
    return res.json({ message: 'Housekeeping task updated successfully' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});
app.put('/api/housekeeping/tasks_legacy/:id', authenticate, async (req, res) => {
  try {
    const { title, description, due_date, reoccurrence, reoccurrence_days, reoccurrence_months, assigned_to_user_id, status } = req.body;
    if (!title || !title.trim() || !due_date) {
      return res.status(400).json({ error: 'Title and due date are required' });
    }
    const db = await getDb();
    await db.run(`
      UPDATE housekeeping_tasks
      SET title = ?, description = ?, due_date = ?, reoccurrence = ?, reoccurrence_days = ?, reoccurrence_months = ?, assigned_to_user_id = ?, status = ?
      WHERE id = ?
    `, [title.trim(), description, due_date, reoccurrence || 'none', reoccurrence_days || null, reoccurrence_months || null, assigned_to_user_id || null, status || 'pending', req.params.id]);
    res.json({ message: 'Housekeeping task updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/housekeeping/tasks/:id
app.delete('/api/housekeeping/tasks/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    await db.run('DELETE FROM housekeeping_tasks WHERE id = ?', [req.params.id]);
    res.json({ message: 'Housekeeping task deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/housekeeping/tasks/:id/complete
app.post('/api/housekeeping/tasks/:id/complete', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const task = await db.get('SELECT * FROM housekeeping_tasks WHERE id = ?', [req.params.id]);
    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // Insert into housekeeping logs
    await db.run(`
      INSERT INTO housekeeping_logs (task_id, task_title, completed_by_user_id)
      VALUES (?, ?, ?)
    `, [task.id, task.title, req.user.id]);

    if (task.reoccurrence && task.reoccurrence !== 'none') {
      // Calculate next due date
      const nextDue = calculateNextDueDate(task.due_date, task.reoccurrence, task.reoccurrence_days, task.reoccurrence_months);
      await db.run(`
        UPDATE housekeeping_tasks
        SET due_date = ?, status = 'pending'
        WHERE id = ?
      `, [nextDue, task.id]);
      res.json({ message: 'Task logged and scheduled for next occurrence', next_due_date: nextDue });
    } else {
      // Mark as completed
      await db.run(`
        UPDATE housekeeping_tasks
        SET status = 'completed'
        WHERE id = ?
      `, [task.id]);
      res.json({ message: 'Task marked as completed' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/housekeeping/tasks/:id/miss
app.post('/api/housekeeping/tasks/:id/miss', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const task = await db.get('SELECT * FROM housekeeping_tasks WHERE id = ?', [req.params.id]);
    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }
    if (!task.reoccurrence || task.reoccurrence === 'none') {
      return res.status(400).json({ error: 'Only recurring tasks can be marked as missed' });
    }
    const nextDue = calculateNextDueDate(task.due_date, task.reoccurrence, task.reoccurrence_days, task.reoccurrence_months);
    await db.run(`
      UPDATE housekeeping_tasks
      SET due_date = ?, status = 'pending'
      WHERE id = ?
    `, [nextDue, task.id]);
    res.json({ message: 'Task marked as missed and moved to next scheduled date', next_due_date: nextDue });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/housekeeping/tasks/:id/grab
app.post('/api/housekeeping/tasks/:id/grab', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    await db.run(`
      UPDATE housekeeping_tasks
      SET assigned_to_user_id = ?
      WHERE id = ?
    `, [req.user.id, req.params.id]);
    res.json({ message: 'Task grabbed successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/housekeeping/logs
app.get('/api/housekeeping/logs', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const logs = await db.all(`
      SELECT l.*, u.username as completed_by_username, u.display_name as completed_by_display_name
      FROM housekeeping_logs l
      LEFT JOIN users u ON l.completed_by_user_id = u.id
      ORDER BY l.completed_at DESC
      LIMIT 50
    `);
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- FOCUSFLOW LOCAL INTEGRATION ENDPOINTS ---

function getUserToday(user) {
  const tz = normalizeTimezone(user?.timezone || 'America/New_York');
  return new Date().toLocaleDateString('sv', { timeZone: tz });
}

// PROJECTS
app.get('/api/focusflow/projects', authenticate, async (req, res) => {
  try {
    const projects = await getAllProjects(req.user?.id || 1);
    res.json(projects);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/projects', authenticate, async (req, res) => {
  try {
    const projectId = await createProject(req.body);
    res.status(201).json({ id: projectId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/focusflow/projects/:id', authenticate, async (req, res) => {
  try {
    await updateProject(req.params.id, req.body);
    res.json({ message: 'Project updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/focusflow/projects/:id', authenticate, async (req, res) => {
  try {
    await deleteProject(req.params.id);
    res.json({ message: 'Project deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// TASKS
app.get('/api/focusflow/tasks', authenticate, async (req, res) => {
  try {
    const todayStr = getUserToday(req.user);
    const db = await getDb();
    
    // Auto-update tasks due today to status = 'today' if they are pending
    await db.run(
      "UPDATE tasks SET status = 'today' WHERE user_id = ? AND due_date = ? AND status NOT IN ('completed', 'archived')",
      [req.user.id, todayStr]
    );

    const filters = {
      search: req.query.q || null,
      project_id: req.query.project_id || null,
      status: req.query.status || null,
      priority: req.query.priority || null,
      due_date: req.query.due_date || null,
      routine_id: req.query.routine_id || null,
      habit_id: req.query.habit_id || null,
      include_routines: req.query.include_routines === 'true' || null,
      include_habits: req.query.include_habits === 'true' || null,
      exclude_hidden_from_dashboard: req.query.exclude_hidden_from_dashboard === 'true' || null
    };
    const tasks = await getAllTasks(req.user.id, filters, todayStr);
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function canAccessTask(userId, task, user = null) {
  if (!task) return false;
  if (!userId) return false;
  if (task.user_id === userId || task.user_id === null) return true;
  if (Number(userId) === 1) return true;
  if (user && (user.role_name === 'Administrator' || user.role_name === 'admin' || user.role === 'admin')) return true;
  if (task.project_id) {
    const project = await getProjectById(task.project_id);
    if (project && (project.is_shared === 1 || project.name === 'Inbox')) {
      return true;
    }
  }
  return false;
}

app.get('/api/focusflow/tasks/:id', authenticate, async (req, res) => {
  try {
    const taskIdStr = String(req.params.id);
    if (taskIdStr.startsWith('housekeeping-')) {
      const hkId = parseInt(taskIdStr.split('-')[1]);
      const db = await getDb();
      const hkProject = await db.get("SELECT id, name FROM projects WHERE name = 'Housekeeping'");
      const task = await db.get(`
        SELECT 'housekeeping-' || h.id as id, h.assigned_to_user_id as user_id, h.title, h.description, h.status, h.due_date,
               h.reoccurrence, h.reoccurrence_days, h.reoccurrence_months,
               ? as project_id, 'Housekeeping' as project_name, 'Housekeeping' as project,
               0 as estimated_time, 0 as estimatedMins,
               CASE WHEN h.status = 'completed' THEN 1 ELSE 0 END as completed,
               CASE WHEN h.status = 'completed' THEN 1 ELSE 0 END as is_completed
        FROM housekeeping_tasks h
        WHERE h.id = ?
      `, [hkProject?.id || null, hkId]);
      if (!task) return res.status(404).json({ error: 'Task not found' });
      task.subtasks = [];
      return res.json(task);
    }
    const task = await getTaskById(req.params.id);
    const hasAccess = await canAccessTask(req.user.id, task, req.user);
    if (!hasAccess) {
      return res.status(404).json({ error: 'Task not found' });
    }
    res.json(task);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/tasks', authenticate, async (req, res) => {
  try {
    const taskId = await createTask(req.user.id, req.body);
    await sendNotification('New Task Created', `Task "${req.body.title}" has been created.`, 'Task Created');
    res.status(201).json({ id: taskId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/focusflow/tasks/:id', authenticate, async (req, res) => {
  try {
    const taskIdStr = String(req.params.id);
    if (taskIdStr.startsWith('housekeeping-')) {
      const hkId = parseInt(taskIdStr.split('-')[1]);
      const { title, description, due_date, reoccurrence, assigned_to_user_id, status } = req.body;
      const db = await getDb();
      await db.run(`
        UPDATE housekeeping_tasks
        SET title = ?, description = ?, due_date = ?, reoccurrence = ?, assigned_to_user_id = ?, status = ?
        WHERE id = ?
      `, [title.trim(), description, due_date, reoccurrence || 'none', assigned_to_user_id || null, status || 'pending', hkId]);
      return res.json({ message: 'Housekeeping task updated successfully' });
    }
    const existing = await getTaskById(req.params.id);
    const hasAccess = await canAccessTask(req.user.id, existing, req.user);
    if (!hasAccess) {
      return res.status(404).json({ error: 'Task not found' });
    }
    const assignedUserId = req.body.user_id || existing.user_id;
    await updateTask(req.params.id, { ...req.body, user_id: assignedUserId });
    res.json({ message: 'Task updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/focusflow/tasks/:id', authenticate, async (req, res) => {
  if (String(req.params.id).startsWith('todo-')) {
    try {
      const todoId = String(req.params.id).replace(/^todo-/, '');
      const db = await getDb();
      await db.run("DELETE FROM todo_tasks WHERE id = ?", [todoId]);
      return res.json({ message: 'Todo task deleted successfully' });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }
  try {
    const taskIdStr = String(req.params.id);
    if (taskIdStr.startsWith('housekeeping-')) {
      const hkId = parseInt(taskIdStr.split('-')[1]);
      const db = await getDb();
      await db.run('DELETE FROM housekeeping_tasks WHERE id = ?', [hkId]);
      return res.json({ message: 'Housekeeping task deleted successfully' });
    }
    const existing = await getTaskById(req.params.id);
    const hasAccess = await canAccessTask(req.user.id, existing, req.user);
    if (!hasAccess) {
      return res.status(404).json({ error: 'Task not found' });
    }
    await deleteTask(req.params.id);
    res.json({ message: 'Task deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/tasks/:id/complete', authenticate, async (req, res) => {
  if (String(req.params.id).startsWith('todo-')) {
    try {
      const todoId = String(req.params.id).replace(/^todo-/, '');
      const db = await getDb();
      const status = req.body.completed ? 'completed' : 'pending';
      await db.run("UPDATE todo_tasks SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [status, todoId]);
      return res.json({ message: 'Todo task status updated successfully' });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }
  try {
    const taskIdStr = String(req.params.id);
    if (taskIdStr.startsWith('housekeeping-')) {
      const hkId = parseInt(taskIdStr.split('-')[1]);
      const db = await getDb();
      const task = await db.get('SELECT * FROM housekeeping_tasks WHERE id = ?', [hkId]);
      if (!task) {
        return res.status(404).json({ error: 'Task not found' });
      }

      // Insert into housekeeping logs
      await db.run(`
        INSERT INTO housekeeping_logs (task_id, task_title, completed_by_user_id)
        VALUES (?, ?, ?)
      `, [task.id, task.title, req.user.id]);

      if (task.reoccurrence && task.reoccurrence !== 'none') {
        // Calculate next due date
        const nextDue = calculateNextDueDate(task.due_date, task.reoccurrence, task.reoccurrence_days, task.reoccurrence_months);
        await db.run(`
          UPDATE housekeeping_tasks
          SET due_date = ?, status = 'pending'
          WHERE id = ?
        `, [nextDue, task.id]);
        return res.json({ message: 'Task logged and scheduled for next occurrence', next_due_date: nextDue });
      } else {
        await db.run(`
          UPDATE housekeeping_tasks
          SET status = 'completed'
          WHERE id = ?
        `, [task.id]);
        return res.json({ message: 'Task marked as completed' });
      }
    }
    const existingTask = await getTaskById(req.params.id);
    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found' });
    }
    const hasAccess = await canAccessTask(req.user.id, existingTask, req.user);
    if (!hasAccess) {
      return res.status(404).json({ error: 'Task not found' });
    }

    if (req.body.completed && (existingTask.is_recurring === 1 || (existingTask.recurrence_pattern && existingTask.recurrence_pattern !== 'none'))) {
      const todayStr = getUserToday(req.user);
      const baseDue = existingTask.due_date || todayStr;
      const nextDue = calculateNextDueDate(baseDue, existingTask.recurrence_pattern || 'daily');
      const nextStatus = nextDue === todayStr ? 'today' : 'backlog';
      const db = await getDb();
      await db.run(
        "UPDATE tasks SET due_date = ?, status = ? WHERE id = ?",
        [nextDue, nextStatus, existingTask.id]
      );
      await updateUserStreak(req.user.id);
      await sendNotification('Task Completed', `Task "${req.body.title || existingTask.title || 'Untitled'}" was completed! 🎯`, 'Task Completed');
      return res.json({ message: 'Recurring task completed and scheduled for next occurrence', next_due_date: nextDue });
    }

    const success = await completeTask(req.user.id, req.params.id, req.body.completed);
    if (!success) {
      return res.status(404).json({ error: 'Task not found or update failed' });
    }
    if (req.body.completed) {
      await sendNotification('Task Completed', `Task "${req.body.title || existingTask.title || 'Untitled'}" was completed! 🎯`, 'Task Completed');
    }
    res.json({ message: 'Task status updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/tasks/:id/miss', authenticate, async (req, res) => {
  try {
    const taskIdStr = String(req.params.id);
    if (taskIdStr.startsWith('housekeeping-')) {
      const hkId = parseInt(taskIdStr.split('-')[1], 10);
      const db = await getDb();
      const task = await db.get('SELECT * FROM housekeeping_tasks WHERE id = ?', [hkId]);
      if (!task) {
        return res.status(404).json({ error: 'Task not found' });
      }
      if (!task.reoccurrence || task.reoccurrence === 'none') {
        return res.status(400).json({ error: 'Only recurring tasks can be marked as missed' });
      }
      const nextDue = calculateNextDueDate(task.due_date, task.reoccurrence, task.reoccurrence_days, task.reoccurrence_months);
      await db.run(`
        UPDATE housekeeping_tasks
        SET due_date = ?, status = 'pending'
        WHERE id = ?
      `, [nextDue, task.id]);
      return res.json({ message: 'Task marked as missed and moved to next scheduled date', next_due_date: nextDue });
    }

    const existingTask = await getTaskById(req.params.id);
    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found' });
    }
    const hasAccess = await canAccessTask(req.user.id, existingTask, req.user);
    if (!hasAccess) {
      return res.status(404).json({ error: 'Task not found' });
    }
    if (!existingTask.is_recurring && (!existingTask.recurrence_pattern || existingTask.recurrence_pattern === 'none')) {
      return res.status(400).json({ error: 'Only recurring tasks can be marked as missed' });
    }
    const todayStr = getUserToday(req.user);
    const baseDue = existingTask.due_date || todayStr;
    const nextDue = calculateNextDueDate(baseDue, existingTask.recurrence_pattern || 'daily');
    const nextStatus = nextDue === todayStr ? 'today' : 'backlog';
    const db = await getDb();
    await db.run(
      "UPDATE tasks SET due_date = ?, status = ? WHERE id = ?",
      [nextDue, nextStatus, existingTask.id]
    );
    res.json({ message: 'Task marked as missed and moved to next scheduled date', next_due_date: nextDue });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// TIMELOGS
app.get('/api/focusflow/timelogs/active', authenticate, async (req, res) => {
  try {
    const activeLog = await getActiveTimeLog(req.user.id);
    if (!activeLog) {
      return res.status(404).json({ error: 'No active time log' });
    }
    res.json(activeLog);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/timelogs/start', authenticate, async (req, res) => {
  try {
    const { task_id } = req.body;
    if (!task_id) {
      return res.status(400).json({ error: 'Task ID is required' });
    }
    const task = await getTaskById(task_id);
    if (!task || task.user_id !== req.user.id) {
      return res.status(404).json({ error: 'Task not found' });
    }
    const logId = await startTimeLog(task_id);
    res.status(201).json({ id: logId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/timelogs/stop', authenticate, async (req, res) => {
  try {
    const { log_id } = req.body;
    if (!log_id) {
      return res.status(400).json({ error: 'Log ID is required' });
    }
    const success = await stopTimeLog(log_id);
    if (!success) {
      return res.status(404).json({ error: 'Log entry not found or already stopped' });
    }
    res.json({ message: 'Time tracking stopped successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// FOCUS SESSIONS
app.post('/api/focusflow/focus', authenticate, async (req, res) => {
  try {
    const { task_id, type, duration, completed } = req.body;
    if (!duration) {
      return res.status(400).json({ error: 'Duration is required' });
    }
    const sessionId = await createFocusSession(req.user.id, { task_id, type, duration, completed });
    if (completed) {
      await sendNotification('Focus Session Completed', `Completed a ${type} session (${Math.round(duration / 60)} minutes)! ⏱️`, 'Focus Session Completed');
    }
    res.status(201).json({ id: sessionId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// STREAKS
app.get('/api/focusflow/streaks', authenticate, async (req, res) => {
  try {
    const stats = await checkAndResetStreak(req.user.id);
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PROJECT SCHEDULES
app.get('/api/focusflow/projects/:id/schedules', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const schedules = await db.all('SELECT * FROM project_schedules WHERE project_id = ? ORDER BY day_of_week, start_time', [req.params.id]);
    res.json(schedules);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/focusflow/projects/:id/schedules', authenticate, async (req, res) => {
  try {
    const { schedule_enabled, blocks } = req.body;
    const db = await getDb();
    await db.run('BEGIN TRANSACTION');
    await db.run('UPDATE projects SET schedule_enabled = ? WHERE id = ?', [schedule_enabled ? 1 : 0, req.params.id]);
    await db.run('DELETE FROM project_schedules WHERE project_id = ?', [req.params.id]);
    if (Array.isArray(blocks)) {
      for (const b of blocks) {
        await db.run('INSERT INTO project_schedules (project_id, day_of_week, all_day, start_time, end_time) VALUES (?, ?, ?, ?, ?)',
          [req.params.id, b.day_of_week, b.all_day ? 1 : 0, b.start_time || null, b.end_time || null]);
      }
    }
    await db.run('COMMIT');
    res.json({ message: 'Schedule saved' });
  } catch (error) {
    try { const db2 = await getDb(); await db2.run('ROLLBACK'); } catch(_) {}
    res.status(500).json({ error: error.message });
  }
});

// ROUTINES
app.get('/api/focusflow/routines', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    const routines = await db.all('SELECT * FROM routines WHERE user_id = ? ORDER BY sort_order, created_at', [req.user.id]);
    const result = await Promise.all(routines.map(async (r) => {
      const todayLog = await db.get('SELECT id FROM routine_logs WHERE routine_id = ? AND completed_date = ?', [r.id, today]);
      const logs = await db.all('SELECT completed_date FROM routine_logs WHERE routine_id = ? AND user_id = ? ORDER BY completed_date DESC', [r.id, req.user.id]);
      let streak = 0; let checkDate = new Date();
      if (!todayLog) checkDate.setDate(checkDate.getDate() - 1);
      const userTz = normalizeTimezone(req.user.timezone || 'America/New_York');
      for (const log of logs) {
        if (log.completed_date === checkDate.toLocaleDateString('sv', { timeZone: userTz })) {
          streak++;
          checkDate.setDate(checkDate.getDate() - 1);
        } else {
          break;
        }
      }
      const tasks = await db.all('SELECT * FROM tasks WHERE routine_id = ?', [r.id]);
      for (const t of tasks) {
        const taskLog = await db.get('SELECT id FROM routine_task_logs WHERE task_id = ? AND completed_date = ?', [t.id, today]);
        t.completed_today = !!taskLog;
        t.done = !!taskLog;
        t.completed = !!taskLog;
        t.text = t.title;
        const subtasks = await db.all("SELECT id, title, status FROM tasks WHERE parent_id = ? AND is_micro_step = 1", [t.id]);
        t.subtasks = subtasks;
      }
      return { ...r, completed_today: !!todayLog, streak, tasks };
    }));
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/routines', authenticate, async (req, res) => {
  try {
    const { title, name, description, frequency, custom_days, time_of_day, timeOfDay, estimated_time, steps, tasks } = req.body;
    const finalTitle = title || name;
    if (!finalTitle) return res.status(400).json({ error: 'Title is required' });
    const db = await getDb();
    const result = await db.run(
      'INSERT INTO routines (user_id, title, description, frequency, custom_days, time_of_day, estimated_time) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.user.id, finalTitle, description || null, frequency || 'daily', custom_days ? JSON.stringify(custom_days) : null, time_of_day || timeOfDay || 'Morning', estimated_time || 0]
    );
    const routineId = result.lastID;
    const stepList = Array.isArray(steps) ? steps : (Array.isArray(tasks) ? tasks : []);
    const today = getUserToday(req.user);
    for (const s of stepList) {
      const stepTitle = typeof s === 'string' ? s.trim() : (s?.text || s?.title || s?.name || '').trim();
      if (!stepTitle) continue;
      const tRes = await db.run(
        'INSERT INTO tasks (user_id, title, status, routine_id, is_micro_step) VALUES (?, ?, ?, ?, 0)',
        [req.user.id, stepTitle, 'backlog', routineId]
      );
      if (s && (s.done || s.completed || s.completed_today)) {
        await db.run(
          'INSERT OR IGNORE INTO routine_task_logs (task_id, user_id, completed_date) VALUES (?, ?, ?)',
          [tRes.lastID, req.user.id, today]
        );
      }
    }
    return res.status(201).json({ id: routineId, message: 'Routine created' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/routines/:id/reset', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    const routineTasks = await db.all('SELECT id FROM tasks WHERE routine_id = ?', [req.params.id]);
    for (const rt of routineTasks) {
      await db.run('DELETE FROM routine_task_logs WHERE task_id = ? AND completed_date = ?', [rt.id, today]);
    }
    await db.run('DELETE FROM routine_logs WHERE routine_id = ? AND completed_date = ?', [req.params.id, today]);
    return res.json({ message: 'Routine steps reset for today' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/routines_legacy', authenticate, async (req, res) => {
  try {
    const { title, description, frequency, custom_days, time_of_day, estimated_time } = req.body;
    if (!title) return res.status(400).json({ error: 'Title is required' });
    const db = await getDb();
    const result = await db.run('INSERT INTO routines (user_id, title, description, frequency, custom_days, time_of_day, estimated_time) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.user.id, title, description || null, frequency || 'daily', custom_days ? JSON.stringify(custom_days) : null, time_of_day || null, estimated_time || 0]);
    res.status(201).json({ id: result.lastID, message: 'Routine created' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/focusflow/routines/:id', authenticate, async (req, res) => {
  try {
    const { title, description, frequency, custom_days, time_of_day, estimated_time, is_active, sort_order } = req.body;
    const db = await getDb();
    await db.run('UPDATE routines SET title=?, description=?, frequency=?, custom_days=?, time_of_day=?, estimated_time=?, is_active=?, sort_order=? WHERE id=? AND user_id=?',
      [title, description || null, frequency || 'daily', custom_days ? JSON.stringify(custom_days) : null, time_of_day || null, estimated_time || 0, is_active !== undefined ? (is_active ? 1 : 0) : 1, sort_order || 0, req.params.id, req.user.id]);
    res.json({ message: 'Routine updated' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/focusflow/routines/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    await db.run('DELETE FROM routines WHERE id=? AND user_id=?', [req.params.id, req.user.id]);
    res.json({ message: 'Routine deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/routines/:id/complete', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    await db.run('INSERT OR IGNORE INTO routine_logs (routine_id, user_id, completed_date) VALUES (?, ?, ?)', [req.params.id, req.user.id, today]);
    res.json({ message: 'Routine marked complete' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/focusflow/routines/:id/complete', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    await db.run('DELETE FROM routine_logs WHERE routine_id=? AND user_id=? AND completed_date=?', [req.params.id, req.user.id, today]);
    res.json({ message: 'Routine unmarked' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/routines/tasks/:taskId/complete', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    const taskId = req.params.taskId;
    await db.run('INSERT OR IGNORE INTO routine_task_logs (task_id, user_id, completed_date) VALUES (?, ?, ?)',
      [taskId, req.user.id, today]);
    const task = await db.get('SELECT routine_id FROM tasks WHERE id = ?', [taskId]);
    if (task && task.routine_id) {
      const allTasks = await db.all('SELECT id FROM tasks WHERE routine_id = ?', [task.routine_id]);
      if (allTasks.length > 0) {
        const completedTasks = await db.all('SELECT task_id FROM routine_task_logs WHERE completed_date = ? AND task_id IN (' + allTasks.map(() => '?').join(',') + ')', [today, ...allTasks.map(t => t.id)]);
        if (completedTasks.length === allTasks.length) {
          await db.run('INSERT OR IGNORE INTO routine_logs (routine_id, user_id, completed_date) VALUES (?, ?, ?)',
            [task.routine_id, req.user.id, today]);
        }
      }
    }
    res.json({ message: 'Routine task marked complete' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/focusflow/routines/tasks/:taskId/complete', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    const taskId = req.params.taskId;
    await db.run('DELETE FROM routine_task_logs WHERE task_id = ? AND user_id = ? AND completed_date = ?',
      [taskId, req.user.id, today]);
    const task = await db.get('SELECT routine_id FROM tasks WHERE id = ?', [taskId]);
    if (task && task.routine_id) {
      await db.run('DELETE FROM routine_logs WHERE routine_id = ? AND user_id = ? AND completed_date = ?',
        [task.routine_id, req.user.id, today]);
    }
    res.json({ message: 'Routine task unmarked' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// HABITS
app.get('/api/focusflow/habits', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    const habits = await db.all('SELECT * FROM habits WHERE user_id=? ORDER BY sort_order, created_at', [req.user.id]);
    const result = await Promise.all(habits.map(async (h) => {
      const todayLog = await db.get('SELECT id FROM habit_logs WHERE habit_id=? AND completed_date=?', [h.id, today]);
      const logs = await db.all('SELECT completed_date FROM habit_logs WHERE habit_id=? AND user_id=? ORDER BY completed_date DESC', [h.id, req.user.id]);
      let streak = 0; let checkDate = new Date();
      if (!todayLog) checkDate.setDate(checkDate.getDate() - 1);
      const userTz = normalizeTimezone(req.user.timezone || 'America/New_York');
      for (const log of logs) {
        if (log.completed_date === checkDate.toLocaleDateString('sv', { timeZone: userTz })) {
          streak++;
          checkDate.setDate(checkDate.getDate() - 1);
        } else {
          break;
        }
      }
      const thirtyAgo = new Date();
      thirtyAgo.setDate(thirtyAgo.getDate() - 29);
      const recent = await db.get('SELECT COUNT(*) as cnt FROM habit_logs WHERE habit_id=? AND user_id=? AND completed_date>=?', [h.id, req.user.id, thirtyAgo.toLocaleDateString('sv', { timeZone: userTz })]);
      const tasks = await db.all('SELECT * FROM tasks WHERE habit_id = ?', [h.id]);
      for (const t of tasks) {
        if (t.habit_task_type === 'recurring') {
          const taskLog = await db.get('SELECT id FROM habit_task_logs WHERE task_id = ? AND completed_date = ?', [t.id, today]);
          t.completed_today = !!taskLog;
        t.done = !!taskLog;
        t.completed = !!taskLog;
        t.text = t.title;
        } else {
          t.completed_today = t.status === 'completed';
        }
        const subtasks = await db.all("SELECT id, title, status FROM tasks WHERE parent_id = ? AND is_micro_step = 1", [t.id]);
        t.subtasks = subtasks;
      }
      return { ...h, completed_today: !!todayLog, streak, completion_rate: Math.round((recent.cnt / 30) * 100), tasks };
    }));
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/habits', authenticate, async (req, res) => {
  try {
    const { title, description, color, icon, target_frequency, custom_days } = req.body;
    if (!title) return res.status(400).json({ error: 'Title is required' });
    const db = await getDb();
    const result = await db.run('INSERT INTO habits (user_id, title, description, color, icon, target_frequency, custom_days) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.user.id, title, description || null, color || '#3b82f6', icon || 'star', target_frequency || 'daily', custom_days ? JSON.stringify(custom_days) : null]);
    res.status(201).json({ id: result.lastID, message: 'Habit created' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/focusflow/habits/:id', authenticate, async (req, res) => {
  try {
    const { title, description, color, icon, target_frequency, custom_days, is_active, sort_order } = req.body;
    const db = await getDb();
    await db.run('UPDATE habits SET title=?, description=?, color=?, icon=?, target_frequency=?, custom_days=?, is_active=?, sort_order=? WHERE id=? AND user_id=?',
      [title, description || null, color || '#3b82f6', icon || 'star', target_frequency || 'daily', custom_days ? JSON.stringify(custom_days) : null, is_active !== undefined ? (is_active ? 1 : 0) : 1, sort_order || 0, req.params.id, req.user.id]);
    res.json({ message: 'Habit updated' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/focusflow/habits/:id', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    await db.run('DELETE FROM habits WHERE id=? AND user_id=?', [req.params.id, req.user.id]);
    res.json({ message: 'Habit deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/habits/:id/complete', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    await db.run('INSERT OR IGNORE INTO habit_logs (habit_id, user_id, completed_date) VALUES (?, ?, ?)', [req.params.id, req.user.id, today]);
    res.json({ message: 'Habit marked complete' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/focusflow/habits/:id/complete', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    await db.run('DELETE FROM habit_logs WHERE habit_id=? AND user_id=? AND completed_date=?', [req.params.id, req.user.id, today]);
    res.json({ message: 'Habit unmarked' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/focusflow/habits/tasks/:taskId/complete', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    const taskId = req.params.taskId;
    const task = await db.get('SELECT habit_id, habit_task_type FROM tasks WHERE id = ?', [taskId]);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (task.habit_task_type === 'recurring') {
      await db.run('INSERT OR IGNORE INTO habit_task_logs (task_id, user_id, completed_date) VALUES (?, ?, ?)',
        [taskId, req.user.id, today]);
    } else {
      await db.run("UPDATE tasks SET status = 'completed', completed_at = CURRENT_TIMESTAMP WHERE id = ?",
        [taskId]);
    }
    if (task.habit_id) {
      const allTasks = await db.all('SELECT id, habit_task_type, status FROM tasks WHERE habit_id = ?', [task.habit_id]);
      if (allTasks.length > 0) {
        let allDone = true;
        for (const t of allTasks) {
          if (t.habit_task_type === 'recurring') {
            const log = await db.get('SELECT id FROM habit_task_logs WHERE task_id = ? AND completed_date = ?', [t.id, today]);
            if (!log) { allDone = false; break; }
          } else {
            if (t.status !== 'completed') { allDone = false; break; }
          }
        }
        if (allDone) {
          await db.run('INSERT OR IGNORE INTO habit_logs (habit_id, user_id, completed_date) VALUES (?, ?, ?)',
            [task.habit_id, req.user.id, today]);
        }
      }
    }
    res.json({ message: 'Habit task marked complete' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/focusflow/habits/tasks/:taskId/complete', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const today = getUserToday(req.user);
    const taskId = req.params.taskId;
    const task = await db.get('SELECT habit_id, habit_task_type FROM tasks WHERE id = ?', [taskId]);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (task.habit_task_type === 'recurring') {
      await db.run('DELETE FROM habit_task_logs WHERE task_id = ? AND user_id = ? AND completed_date = ?',
        [taskId, req.user.id, today]);
    } else {
      await db.run("UPDATE tasks SET status = 'backlog', completed_at = NULL WHERE id = ?",
        [taskId]);
    }
    if (task.habit_id) {
      await db.run('DELETE FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = ?',
        [task.habit_id, req.user.id, today]);
    }
    res.json({ message: 'Habit task unmarked' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/focusflow/habits/:id/history', authenticate, async (req, res) => {
  try {
    const db = await getDb();
    const ninetyAgo = new Date();
    ninetyAgo.setDate(ninetyAgo.getDate() - 89);
    const userTz = normalizeTimezone(req.user.timezone || 'America/New_York');
    const logs = await db.all('SELECT completed_date FROM habit_logs WHERE habit_id=? AND user_id=? AND completed_date>=? ORDER BY completed_date',
      [req.params.id, req.user.id, ninetyAgo.toLocaleDateString('sv', { timeZone: userTz })]);
    res.json(logs.map(l => l.completed_date));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// SETTINGS
app.get('/api/focusflow/settings', authenticate, async (req, res) => {
  try {
    const settings = await getSettings();
    delete settings.api_key;
    delete settings.notify_smtp_pass;
    delete settings.notify_webhook_secret;
    res.json(settings);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Serve frontend static files in production
const staticPath = path.join(process.cwd(), './public');
app.use(express.static(staticPath));

// Fallback: serve React frontend index.html for all other routes

// Serve frontend build static files (production ready)
const FRONTEND_BUILD_DIR = fs.existsSync(path.join(__dirname, '../frontend/dist'))
  ? path.join(__dirname, '../frontend/dist')
  : path.join(process.cwd(), './public');

if (fs.existsSync(FRONTEND_BUILD_DIR)) {
  app.use(express.static(FRONTEND_BUILD_DIR));
}

// Fallback to index.html for React SPA Routing
app.get('*', (req, res, next) => {
  const isApiRequest = req.path.startsWith('/api') || req.path.startsWith('/uploads');
  if (isApiRequest) {
    return next();
  }
  const indexPath = path.join(FRONTEND_BUILD_DIR, 'index.html');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.status(404).send(`Vite build folder is missing. Expected index.html in "${FRONTEND_BUILD_DIR}".`);
  }
});

// Start Express Server

// --- ANDROID TV COMPANION UDP AUTO-DISCOVERY BEACON ---
function startTvDiscoveryServer(port = 41820) {
  try {
    const udpSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

    udpSocket.on('error', (err) => {
      console.warn('TV Discovery UDP Server warning (safe to ignore if port busy):', err.message);
      try { udpSocket.close(); } catch (e) {}
    });

    udpSocket.on('message', async (msg, rinfo) => {
      const msgStr = msg.toString().trim();
      if (msgStr.includes('FAMILY_HUB_DISCOVER_REQUEST') || msgStr.includes('FAMILY_APP_TV_DISCOVER')) {
        try {
          const settings = await getSettings();
          const responsePayload = JSON.stringify({
            type: 'FAMILY_HUB_DISCOVER_RESPONSE',
            name: settings.app_name || 'Family Hub',
            port: PORT,
            branding_icon: settings.branding_icon || '🏠',
            timestamp: Date.now()
          });
          const replyBuf = Buffer.from(responsePayload);
          udpSocket.send(replyBuf, 0, replyBuf.length, rinfo.port, rinfo.address, (err) => {
            if (err) console.error('Failed to reply to TV discovery ping:', err.message);
          });
        } catch (e) {
          console.error('Error handling TV discovery request:', e.message);
        }
      }
    });

    udpSocket.bind(port, '0.0.0.0', () => {
      console.log(`Android TV Discovery beacon listening on UDP port ${port}`);
    });
  } catch (err) {
    console.warn('Could not start TV UDP Discovery listener:', err.message);
  }
}

const server = app.listen(PORT, '0.0.0.0', async () => {
  console.log(`Server started on http://localhost:${PORT}`);
  startTvDiscoveryServer();
  
  // Bootstrap templates folder
  try {
    await initDefaultTemplate();
    console.log('Default Word templates initialized successfully.');
  } catch (err) {
    console.error('Error initializing default templates:', err.message);
  }

  // Check due today notifications
  checkDueTodayNotifications().catch(console.error);

  // Check expiring ingredients/leftovers
  setTimeout(() => {
    checkExpiringItems().catch(console.error);
  }, 5000);

  // Schedule expiring items checks (every 12 hours)
  setInterval(() => {
    checkExpiringItems().catch(console.error);
  }, 12 * 60 * 60 * 1000);
});

