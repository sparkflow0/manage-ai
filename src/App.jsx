import React, { useState, useEffect, useCallback, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  signInAnonymously, 
  onAuthStateChanged, 
  signInWithCustomToken 
} from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  addDoc, 
  onSnapshot, 
  doc, 
  updateDoc, 
  deleteDoc, 
  query, 
  orderBy, 
  serverTimestamp,
  arrayUnion,
  where,
  getDocs
} from 'firebase/firestore';
import { 
  Upload, 
  FileText, 
  CheckCircle, 
  Clock, 
  User, 
  X, 
  MoreVertical, 
  Calendar, 
  AlertCircle,
  Paperclip,
  ChevronLeft, 
  ChevronDown,
  Activity,
  Search,
  Loader2,
  Sparkles,
  ShieldAlert,
  MessageSquare,
  Copy,
  Settings,
  Plus,
  Trash2,
  Briefcase,
  Mail,
  BarChart2,
  TrendingUp,
  Zap,
  CheckSquare,
  Send,
  Folder,
  File,
  Download,
  Grid,
  List,
  Library,
  Lock,
  LogOut,
  Eye,
  EyeOff,
  Menu
} from 'lucide-react';

/**
 * FIREBASE SETUP
 */
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = 'default-app-id';

/**
 * GEMINI API SETUP
 */
const apiKey = import.meta.env.VITE_GEMINI_API_KEY;

const STATUSES = {
  'new': { label: 'جديد', color: 'bg-blue-100 text-blue-800' },
  'review': { label: 'قيد المراجعة', color: 'bg-yellow-100 text-yellow-800' },
  'progress': { label: 'قيد التنفيذ', color: 'bg-purple-100 text-purple-800' },
  'completed': { label: 'مكتمل', color: 'bg-green-100 text-green-800' },
};

/**
 * UTILITIES
 */
const fixMojibake = (str) => {
  if (!str) return '';
  try {
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) { bytes[i] = str.charCodeAt(i); }
    const decoder = new TextDecoder('windows-1256');
    const decoded = decoder.decode(bytes);
    if (/[\u0600-\u06FF]/.test(decoded)) return decoded;
    return str;
  } catch (e) { return str; }
};

const decodeQuotedPrintable = (text) => {
  if (!text) return '';
  const cleanText = text.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < cleanText.length; i++) {
    if (cleanText[i] === '=') {
      const hex = cleanText.substr(i + 1, 2);
      if (/^[0-9A-F]{2}$/i.test(hex)) {
        bytes.push(parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    bytes.push(cleanText.charCodeAt(i));
  }
  const uint8Arr = new Uint8Array(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(uint8Arr); } 
  catch (e) {
    try { return new TextDecoder('windows-1256', { fatal: true }).decode(uint8Arr); } 
    catch (e2) { return new TextDecoder('iso-8859-1').decode(uint8Arr); }
  }
};

const decodeHeaderValue = (val) => {
  if (!val) return '';
  const rfc2047Regex = /=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi;
  let decoded = val;
  if (val.match(rfc2047Regex)) {
    decoded = val.replace(rfc2047Regex, (match, charset, encoding, text) => {
      try {
        if (encoding.toUpperCase() === 'B') {
          try { return decodeURIComponent(escape(atob(text))); } catch(e) { return atob(text); }
        } else if (encoding.toUpperCase() === 'Q') {
          const cleanText = text.replace(/_/g, ' ');
          return decodeQuotedPrintable(cleanText);
        }
      } catch (e) { return match; }
      return match;
    });
  }
  return fixMojibake(decoded);
};

const parseEml = async (text) => {
  const result = { subject: 'لا يوجد عنوان', from: 'مجهول', date: new Date().toISOString(), body: '', htmlBody: '', attachments: [] };
  
  const processPart = (partText) => {
    const partResult = { body: '', html: '', attachments: [] };
    const headerEndIndex = partText.search(/\r?\n\r?\n/);
    let headerBlock = partText, bodyBlock = '';
    if (headerEndIndex !== -1) {
      headerBlock = partText.substring(0, headerEndIndex);
      bodyBlock = partText.substring(headerEndIndex).trim();
    }
    const unfoldedHeaders = headerBlock.replace(/\r?\n[\t ]+/g, ' ');
    const getHeader = (key) => (unfoldedHeaders.match(new RegExp(`^${key}: (.*)$`, 'im')) || [])[1]?.trim();
    
    const contentType = getHeader('content-type') || '';
    const contentDisp = getHeader('content-disposition') || '';
    const encoding = getHeader('content-transfer-encoding') || '';
    const boundaryMatch = contentType.match(/boundary="?([^";\s]+)"?/i);

    if (boundaryMatch) {
      bodyBlock.split(new RegExp(`--${boundaryMatch[1]}(?:--)?`)).forEach(subPart => {
        if (!subPart.trim()) return;
        const subResult = processPart(subPart);
        partResult.body += subResult.body;
        partResult.html += subResult.html;
        partResult.attachments = [...partResult.attachments, ...subResult.attachments];
      });
    } else {
      let filename = (contentDisp.match(/filename="?([^";\n]+)"?/i) || [])[1] || (contentType.match(/name="?([^";\n]+)"?/i) || [])[1];
      if (filename) filename = decodeHeaderValue(filename);
      
      if ((filename || contentDisp.toLowerCase().includes('attachment')) && encoding.toLowerCase().includes('base64')) {
        partResult.attachments.push({
          name: filename || `file-${Date.now()}.dat`,
          type: contentType.split(';')[0].trim(),
          data: bodyBlock.replace(/\s/g, '')
        });
      } else {
        let decodedBody = bodyBlock;
        if (encoding.toLowerCase() === 'quoted-printable') decodedBody = decodeQuotedPrintable(bodyBlock);
        else if (encoding.toLowerCase() === 'base64') { try { decodedBody = decodeURIComponent(escape(atob(bodyBlock.replace(/\s/g, '')))); } catch(e) { decodedBody = atob(bodyBlock.replace(/\s/g, '')); } }
        decodedBody = fixMojibake(decodedBody);
        if (contentType.toLowerCase().includes('text/html')) partResult.html += decodedBody;
        else partResult.body += decodedBody;
      }
    }
    return partResult;
  };

  const topHeaderEnd = text.search(/\r?\n\r?\n/);
  const topHeaderBlock = topHeaderEnd !== -1 ? text.substring(0, topHeaderEnd) : text;
  const unfoldedTop = topHeaderBlock.replace(/\r?\n[\t ]+/g, ' ');
  const getTopHeader = (key) => (unfoldedTop.match(new RegExp(`^${key}: (.*)$`, 'im')) || [])[1]?.trim();

  result.subject = decodeHeaderValue(getTopHeader('subject') || 'لا يوجد عنوان');
  result.from = decodeHeaderValue(getTopHeader('from') || 'مجهول');
  result.date = getTopHeader('date') || new Date().toISOString();
  const processedContent = processPart(text);
  result.attachments = processedContent.attachments;
  result.body = processedContent.body.trim() || processedContent.html.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim() || "لا يوجد محتوى نصي.";
  return result;
};

const App = () => {
  // Auth State
  const [currentUser, setCurrentUser] = useState(null); 
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // UI State
  const [showMobileMenu, setShowMobileMenu] = useState(false);

  // App State
  const [tickets, setTickets] = useState([]);
  const [staff, setStaff] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [categories, setCategories] = useState([]);
  const [activeTicket, setActiveTicket] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  
  // Staff Management
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffRole, setNewStaffRole] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');

  // Task Management State
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskFiles, setNewTaskFiles] = useState([]); 
  
  const [taskResponseDrafts, setTaskResponseDrafts] = useState({});
  const [responseFiles, setResponseFiles] = useState({}); 
  const [analyzingResponseId, setAnalyzingResponseId] = useState(null);

  // Template Management State
  const [isUploadingTemplate, setIsUploadingTemplate] = useState(false);
  const [uploadCategory, setUploadCategory] = useState('');

  // AI & Features
  const [isRiskAnalyzing, setIsRiskAnalyzing] = useState(false);
  const [isDrafting, setIsDrafting] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyIntent, setReplyIntent] = useState('acknowledge');
  const [uploadProgress, setUploadProgress] = useState('');
  const [view, setView] = useState('board'); 

  useEffect(() => {
    const init = async () => {
      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) await signInWithCustomToken(auth, __initial_auth_token);
      else await signInAnonymously(auth);
    };
    init();
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    if (loginEmail === 'admin' && loginPassword === '342593') {
        setCurrentUser({ id: 'admin', name: 'المدير', role: 'admin', email: 'admin' });
        return;
    }
    try {
        const q = query(collection(db, 'artifacts', appId, 'public', 'data', 'staff_members'), where('email', '==', loginEmail));
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) { setLoginError('المستخدم غير موجود'); return; }
        let foundUser = null;
        querySnapshot.forEach(doc => {
            const data = doc.data();
            if (data.password === loginPassword) { foundUser = { id: doc.id, ...data, role: 'staff' }; }
        });
        if (foundUser) { setCurrentUser(foundUser); } else { setLoginError('كلمة المرور غير صحيحة'); }
    } catch (err) { console.error("Login Error", err); setLoginError('حدث خطأ في تسجيل الدخول'); }
  };

  const handleLogout = () => { setCurrentUser(null); setLoginEmail(''); setLoginPassword(''); setView('board'); };

  useEffect(() => {
    if (!currentUser) return;
    const unsub = onSnapshot(query(collection(db, 'artifacts', appId, 'public', 'data', 'email_tickets')), (s) => {
      const t = s.docs.map(d => ({ id: d.id, ...d.data() }));
      t.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setTickets(t);
    });
    return () => unsub();
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    const unsub = onSnapshot(query(collection(db, 'artifacts', appId, 'public', 'data', 'staff_members')), (s) => {
      setStaff(s.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    const unsubTemps = onSnapshot(query(collection(db, 'artifacts', appId, 'public', 'data', 'template_files')), (s) => {
        setTemplates(s.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    const unsubCats = onSnapshot(query(collection(db, 'artifacts', appId, 'public', 'data', 'template_categories')), (s) => {
        setCategories(s.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => { unsubTemps(); unsubCats(); };
  }, [currentUser]);

  const readFiles = (files) => {
      return Promise.all(Array.from(files).map(file => {
          return new Promise((resolve) => {
              const reader = new FileReader();
              reader.onload = (e) => {
                  resolve({
                      name: file.name,
                      type: file.type,
                      size: file.size,
                      data: e.target.result.split(',')[1] 
                  });
              };
              reader.readAsDataURL(file);
          });
      }));
  };

  const downloadAttachment = (att) => {
      const link = document.createElement('a');
      link.href = `data:${att.type};base64,${att.data}`;
      link.download = att.name;
      link.click();
  };

  const handleTemplateUpload = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!uploadCategory.trim()) { alert("يرجى اختيار أو إدخال تصنيف."); return; }
      if (file.size > 500000) { alert("الملف كبير جداً (الحد الأقصى 500 كيلوبايت)."); return; }
      const catExists = categories.find(c => c.name.toLowerCase() === uploadCategory.toLowerCase());
      if (!catExists) {
          try { await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'template_categories'), { name: uploadCategory, createdAt: serverTimestamp() }); } catch(e) {}
      }
      const reader = new FileReader();
      reader.onload = async (evt) => {
          const base64 = evt.target.result.split(',')[1];
          await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'template_files'), {
              name: file.name, type: file.type, size: file.size, data: base64, category: uploadCategory, uploadedAt: serverTimestamp()
          });
          setIsUploadingTemplate(false);
          setUploadCategory('');
      };
      reader.readAsDataURL(file);
  };

  const handleDeleteTemplate = async (id) => {
      if(confirm("هل أنت متأكد من حذف هذا النموذج؟")) await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'template_files', id));
  };

  const handleNewTaskFiles = async (e) => {
      const files = await readFiles(e.target.files);
      setNewTaskFiles(prev => [...prev, ...files]);
  };

  const handleResponseFiles = async (e, taskId) => {
      const files = await readFiles(e.target.files);
      setResponseFiles(prev => ({ ...prev, [taskId]: [...(prev[taskId] || []), ...files] }));
  };

  const addTask = async () => {
    if (!newTaskDesc || !newTaskAssignee || !activeTicket) return;
    const task = { id: crypto.randomUUID(), description: newTaskDesc, assigneeId: newTaskAssignee, dueDate: newTaskDue, createdAt: new Date().toISOString(), status: 'pending', responses: [], attachments: newTaskFiles };
    try {
        const ref = doc(db, 'artifacts', appId, 'public', 'data', 'email_tickets', activeTicket.id);
        await updateDoc(ref, { tasks: arrayUnion(task) });
        setActiveTicket(prev => ({ ...prev, tasks: [...(prev.tasks || []), task] }));
        setNewTaskDesc(''); setNewTaskAssignee(''); setNewTaskDue(''); setNewTaskFiles([]); 
    } catch (e) { console.error(e); }
  };

  const submitTaskResponse = async (taskId) => {
    const text = taskResponseDrafts[taskId];
    const files = responseFiles[taskId] || [];
    if (!text && files.length === 0) return;
    setAnalyzingResponseId(taskId);
    
    let analysis = { completed: false, sentiment: 'Neutral', qualityScore: 50 };
    try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ contents: [{ parts: [{ text: `Analyze this employee response. Task: "${activeTicket.tasks.find(t => t.id === taskId)?.description}" Response: "${text}" Output JSON: { "completed": boolean, "sentiment": "Positive/Neutral/Negative", "qualityScore": number (0-100), "feedback": "Short critique in Arabic" }` }] }], generationConfig: { responseMimeType: "application/json" } })
            });
        const data = await response.json();
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        const cleanText = rawText.replace(/```json|```/g, '').trim();
        const jsonStart = cleanText.indexOf('{');
        const jsonEnd = cleanText.lastIndexOf('}');
        if (jsonStart !== -1 && jsonEnd !== -1) {
            analysis = JSON.parse(cleanText.substring(jsonStart, jsonEnd + 1));
        } else {
            analysis = { completed: true, sentiment: 'Neutral', qualityScore: 50, feedback: 'تم الاستلام (تعذر التحليل التلقائي)' };
        }
    } catch (e) { 
        console.error("AI Analysis Failed", e); 
        analysis = { completed: true, sentiment: 'Neutral', qualityScore: 50, feedback: 'خطأ في التحليل' };
    }

    const newResponse = { id: crypto.randomUUID(), authorId: currentUser.id, authorName: currentUser.name, text: text || '(مرفق فقط)', timestamp: new Date().toISOString(), analysis: analysis, attachments: files };
    const updatedTasks = activeTicket.tasks.map(t => {
        if (t.id === taskId) return { ...t, status: analysis.completed ? 'completed' : 'in_progress', responses: [...(t.responses || []), newResponse] };
        return t;
    });

    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'email_tickets', activeTicket.id), { tasks: updatedTasks });
    setActiveTicket(prev => ({ ...prev, tasks: updatedTasks }));
    setTaskResponseDrafts(prev => ({ ...prev, [taskId]: '' }));
    setResponseFiles(prev => ({ ...prev, [taskId]: [] }));
    setAnalyzingResponseId(null);
  };

  const calculatePerformance = () => {
    const stats = {};
    staff.forEach(s => { stats[s.id] = { name: s.name, responses: 0, completedTasks: 0, avgQuality: 0, totalQuality: 0, avgTimeHours: 0, totalTimeHours: 0, sentimentCounts: {} }; });
    tickets.forEach(ticket => {
        if (!ticket.tasks) return;
        ticket.tasks.forEach(task => {
            if (!task.responses || task.responses.length === 0) return;
            const assigneeStats = stats[task.assigneeId];
            if (!assigneeStats) return;
            assigneeStats.responses += task.responses.length;
            if (task.status === 'completed') assigneeStats.completedTasks++;
            task.responses.forEach(resp => {
                if (resp.analysis?.qualityScore) assigneeStats.totalQuality += resp.analysis.qualityScore;
                const sent = resp.analysis?.sentiment || 'Neutral';
                assigneeStats.sentimentCounts[sent] = (assigneeStats.sentimentCounts[sent] || 0) + 1;
                const diffMs = new Date(resp.timestamp) - new Date(task.createdAt);
                assigneeStats.totalTimeHours += (diffMs / (1000 * 60 * 60));
            });
        });
    });
    Object.values(stats).forEach(s => {
        if (s.responses > 0) {
            s.avgQuality = Math.round(s.totalQuality / s.responses);
            s.avgTimeHours = parseFloat((s.totalTimeHours / s.responses).toFixed(1));
        }
    });
    return Object.values(stats);
  };

  const handleSmartReply = async () => {
    if (!activeTicket) return;
    setIsDrafting(true);
    setReplyDraft('');
    let specificInstructions = "";
    if (replyIntent === 'decline') {
        specificInstructions = `USE THIS EXACT STRUCTURE AND TONE FOR DECLINING (inspired by official protocol): "السلام عليكم ورحمة الله وبركاته، نتقدم لسعادتكم بخالص الشكر والتقدير على دعوتكم الكريمة... [Mention event/context], مقدّرين لكم حسن الاستضافة وكرم المبادرة. ونود إحاطتكم بأن معالي الشيخ/ [Title], وزير المواصلات والاتصالات، لن يتمكن من الحضور نظرًا لالتزامات رسمية قائمة... مع خالص تمنياتنا لكم... وبما يعزّز التعاون المشترك بين بلدينا الشقيقين."`;
    }
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: `Draft a professional email reply on behalf of His Excellency (H.E.). Intent: ${replyIntent} LANGUAGE INSTRUCTION: STRICTLY ARABIC. Use proper UTF-8 encoding. TONE: Formal, diplomatic, and authoritative. ${specificInstructions} Context: Subject: ${activeTicket.topic} Sender: ${activeTicket.sender} Summary: ${activeTicket.summary}` }] }] })
        });
      const data = await response.json();
      const draft = data.candidates?.[0]?.content?.parts?.[0]?.text || "تعذر إنشاء المسودة.";
      setReplyDraft(draft);
    } catch (err) { console.error(err); alert("فشل في إنشاء المسودة."); } finally { setIsDrafting(false); }
  };

  const handleAddStaff = async () => {
    if (!newStaffName || !newStaffEmail || !newStaffPassword) return;
    await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'staff_members'), {
      name: newStaffName, email: newStaffEmail, password: newStaffPassword, role: newStaffRole || 'موظف', createdAt: serverTimestamp()
    });
    setNewStaffName(''); setNewStaffEmail(''); setNewStaffRole(''); setNewStaffPassword('');
  };

  const handleRemoveStaff = async (id) => {
    if (!confirm('هل أنت متأكد من حذف الموظف؟')) return;
    await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'staff_members', id));
  };

  const analyzeEmailWithGemini = async (emailData) => {
    setUploadProgress('جاري استشارة المدير الذكي...');
    const isSupported = (type) => { return ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'].includes(type); };
    const parts = [
        { text: `Analyze this email and its attachments content. Output JSON: { "summary": "Arabic summary including insights from attachments if any", "requirements": ["Arabic list"], "recommendedActions": ["إعداد تقرير لسعادة الوزير", "صياغة خطاب رد", "تحويل للإدارة المختصة", "اجتماع داخلي", "لا يوجد إجراء"], "dueDate": "YYYY-MM-DD" or "None", "priority": "High"/"Medium" }. Email Body: ${emailData.body.substring(0, 30000)}` }
    ];
    emailData.attachments.forEach(att => {
        if (isSupported(att.type)) {
            parts.push({ inlineData: { mimeType: att.type, data: att.data } });
        } else if (att.type.includes('word') || att.type.includes('presentation') || att.type.includes('officedocument')) {
             parts[0].text += `\n\n[Attachment Present: ${att.name} (${att.type}) - Note: Analysis of non-PDF office docs is limited in this mode]`;
        }
    });
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: "application/json" } })
      });
      const data = await response.json();
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
      const cleanText = rawText.replace(/```json|```/g, '').trim();
      const jsonStart = cleanText.indexOf('{');
      const jsonEnd = cleanText.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd !== -1) { return JSON.parse(cleanText.substring(jsonStart, jsonEnd + 1)); } else { return { summary: "فشل التحليل التلقائي", requirements: [], recommendedActions: [], dueDate: "None", priority: "Medium" }; }
    } catch (err) { console.error("AI Error", err); return { summary: "خطأ في الاتصال", requirements: [], recommendedActions: [], dueDate: "None", priority: "Medium" }; }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsAnalyzing(true);
    setUploadProgress('جاري قراءة الملف...');
    const reader = new FileReader();
    reader.onload = async (evt) => {
        const parsed = await parseEml(evt.target.result);
        setUploadProgress('تحليل الذكاء الاصطناعي...');
        const aiData = await analyzeEmailWithGemini(parsed);
        const storedAtt = parsed.attachments.map(a => ({ name: a.name, type: a.type, data: a.data.length < 100000 ? a.data : null, sizeWarning: a.data.length >= 100000 }));
        await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'email_tickets'), {
            originalSubject: parsed.subject, sender: parsed.from, receivedDate: parsed.date, fullBody: parsed.body.substring(0, 100000),
            topic: parsed.subject, ...aiData, attachments: storedAtt, status: 'new', assignee: null, tasks: [], createdAt: serverTimestamp()
        });
        setIsAnalyzing(false);
    };
    reader.readAsText(file);
  };

  const deleteTicket = async (id) => { if(confirm("هل أنت متأكد من الحذف؟")) { await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'email_tickets', id)); setActiveTicket(null); } };
  const updateTicket = async (id, data) => { await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'email_tickets', id), data); if (activeTicket?.id === id) setActiveTicket(prev => ({...prev, ...data})); };

  if (!currentUser) {
      return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center font-sans" dir="rtl">
            <style>{`@import url('https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700&display=swap'); body { font-family: 'Tajawal', sans-serif; }`}</style>
            <div className="bg-white p-8 rounded-2xl shadow-xl w-full max-w-md border border-slate-200">
                <div className="text-center mb-8">
                    <div className="w-16 h-16 bg-blue-600 rounded-full flex items-center justify-center text-white mx-auto mb-4 shadow-lg shadow-blue-200">
                        <Activity className="w-8 h-8" />
                    </div>
                    <h1 className="text-2xl font-bold text-slate-800">Manage AI</h1>
                    <p className="text-slate-500">تسجيل الدخول للمتابعة</p>
                </div>
                <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                        <label className="block text-sm font-bold text-slate-700 mb-1">البريد الإلكتروني / اسم المستخدم</label>
                        <input type="text" className="w-full border border-slate-300 rounded-lg px-4 py-3 focus:ring-2 focus:ring-blue-500 outline-none transition-all" placeholder="أدخل البريد الإلكتروني" value={loginEmail} onChange={e => setLoginEmail(e.target.value)} />
                    </div>
                    <div>
                        <label className="block text-sm font-bold text-slate-700 mb-1">كلمة المرور</label>
                        <div className="relative">
                            <input type={showPassword ? "text" : "password"} className="w-full border border-slate-300 rounded-lg px-4 py-3 focus:ring-2 focus:ring-blue-500 outline-none transition-all" placeholder="••••••" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} />
                            <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute left-3 top-3.5 text-slate-400 hover:text-slate-600">{showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}</button>
                        </div>
                    </div>
                    {loginError && <p className="text-red-500 text-sm text-center bg-red-50 p-2 rounded">{loginError}</p>}
                    <button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-lg shadow-md transition-all flex justify-center items-center gap-2">تسجيل الدخول <ChevronLeft className="w-5 h-5" /></button>
                </form>
            </div>
        </div>
      );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col md:flex-row" dir="rtl">
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700&display=swap'); body { font-family: 'Tajawal', sans-serif; }`}</style>
      
      <div className="md:hidden bg-white border-b border-slate-200 p-4 flex justify-between items-center z-40">
          <div className="flex items-center gap-2 font-bold text-blue-600"><Activity className="w-6 h-6" /><span>Manage AI</span></div>
          <button onClick={() => setShowMobileMenu(!showMobileMenu)} className="p-2 hover:bg-slate-100 rounded-lg"><Menu className="w-6 h-6 text-slate-600" /></button>
      </div>
      {showMobileMenu && <div className="fixed inset-0 bg-black/50 z-30 md:hidden" onClick={() => setShowMobileMenu(false)} />}
      <div className={`fixed inset-y-0 right-0 w-64 bg-white border-l border-slate-200 flex flex-col transform transition-transform duration-300 z-40 md:static md:translate-x-0 ${showMobileMenu ? 'translate-x-0' : 'translate-x-full'}`}>
        <div className="p-6 border-b border-slate-100 hidden md:block">
          <div className="flex items-center gap-2 text-blue-600 font-bold text-xl"><Activity className="w-6 h-6" /><span>Manage <span className="text-slate-800">AI</span></span></div>
          <p className="text-xs text-slate-500 mt-1">نظام معالجة البريد الإلكتروني</p>
        </div>
        <div className="p-4">
          <label className={`flex flex-col items-center justify-center w-full h-32 border-2 border-dashed rounded-xl cursor-pointer transition-all ${isAnalyzing ? 'border-blue-400 bg-blue-50' : 'hover:border-blue-500 hover:bg-slate-50'}`}>
            {isAnalyzing ? <Loader2 className="w-8 h-8 text-blue-500 animate-spin" /> : <Upload className="w-8 h-8 text-slate-400" />}
            {!isAnalyzing && <p className="text-sm text-slate-600 mt-2">أسقط ملف EML</p>}
            <input type="file" className="hidden" accept=".eml" onChange={handleFileUpload} />
          </label>
        </div>
        <nav className="px-4 mt-2 space-y-1 flex-1">
           <button onClick={() => {setView('board'); setShowMobileMenu(false);}} className={`w-full flex items-center gap-3 px-4 py-2 text-sm font-medium rounded-lg ${view === 'board' ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50'}`}><FileText className="w-4 h-4" /> الرئيسية</button>
           {currentUser.role === 'admin' && (
               <>
                <button onClick={() => {setView('performance'); setShowMobileMenu(false);}} className={`w-full flex items-center gap-3 px-4 py-2 text-sm font-medium rounded-lg ${view === 'performance' ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50'}`}><BarChart2 className="w-4 h-4" /> الأداء والتحليل</button>
                <button onClick={() => {setView('settings'); setShowMobileMenu(false);}} className={`w-full flex items-center gap-3 px-4 py-2 text-sm font-medium rounded-lg ${view === 'settings' ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50'}`}><Settings className="w-4 h-4" /> إعدادات الفريق</button>
               </>
           )}
           <button onClick={() => {setView('templates'); setShowMobileMenu(false);}} className={`w-full flex items-center gap-3 px-4 py-2 text-sm font-medium rounded-lg ${view === 'templates' ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50'}`}><Library className="w-4 h-4" /> النماذج</button>
        </nav>
        <div className="p-4 border-t border-slate-100">
            <div className="text-xs text-slate-400 text-center mb-3">Manage AI v1.2</div>
            <button onClick={handleLogout} className="w-full flex items-center gap-2 text-red-500 hover:bg-red-50 px-4 py-2 rounded-lg text-sm font-bold transition-colors"><LogOut className="w-4 h-4" /> تسجيل خروج</button>
        </div>
      </div>

      <div className="flex-1 flex flex-col h-screen overflow-hidden">
        <div className="h-16 border-b border-slate-200 bg-white flex items-center justify-between px-6 flex-shrink-0">
          <h1 className="text-lg font-semibold text-slate-800 hidden md:block">{view === 'board' ? 'لوحة المتابعة' : view === 'performance' ? 'تحليلات الموظفين' : view === 'templates' ? 'مكتبة النماذج' : 'إدارة الفريق'}</h1>
          <h1 className="text-lg font-semibold text-slate-800 md:hidden">{view === 'board' ? 'لوحة المتابعة' : view === 'performance' ? 'تحليلات' : view === 'templates' ? 'النماذج' : 'الفريق'}</h1>
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold text-slate-600 hidden md:block">{currentUser.name}</span>
            <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center text-white font-bold shadow-md">{currentUser.name[0]}</div>
          </div>
        </div>

        {view === 'board' && (
            <div className="flex-1 overflow-auto p-4 md:p-6 bg-slate-50/50">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {tickets.map(ticket => (
                    <div key={ticket.id} onClick={() => setActiveTicket(ticket)} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm hover:shadow-md transition-all cursor-pointer group relative">
                      {ticket.priority === 'High' && <div className="absolute top-0 right-0 w-1 h-full bg-red-500 rounded-r-xl" />}
                      <div className="flex justify-between items-center mb-3 pr-2">
                        <span className={`px-2 py-1 rounded-full text-xs font-bold ${STATUSES[ticket.status].color}`}>{STATUSES[ticket.status].label}</span>
                        <span className="text-xs text-slate-400">{new Date(ticket.createdAt?.seconds * 1000).toLocaleDateString('ar-EG')}</span>
                      </div>
                      <h3 dir="auto" className="font-semibold text-slate-800 mb-1 pr-2 truncate">{ticket.topic}</h3>
                      <p dir="auto" className="text-sm text-slate-500 line-clamp-2 mb-4 pr-2">{ticket.summary}</p>
                      <div className="flex items-center justify-between pt-3 border-t border-slate-100 pr-2">
                         <div className="flex gap-3">
                            {ticket.attachments?.length > 0 && <div className="flex items-center text-xs text-slate-500"><Paperclip className="w-3 h-3 ml-1" />{ticket.attachments.length}</div>}
                            {ticket.tasks?.length > 0 && <div className="flex items-center text-xs text-slate-500"><CheckSquare className="w-3 h-3 ml-1" />{ticket.tasks.filter(t => t.status === 'completed').length}/{ticket.tasks.length}</div>}
                         </div>
                      </div>
                    </div>
                  ))}
                </div>
            </div>
        )}

        {view === 'templates' && (
            <div className="flex-1 p-4 md:p-8 bg-slate-50/50 overflow-y-auto relative">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                    <div><h2 className="text-2xl font-bold text-slate-800">مكتبة النماذج</h2><p className="text-slate-500">أصول ومسودات المنظمة</p></div>
                    {currentUser.role === 'admin' && (<button onClick={() => setIsUploadingTemplate(true)} className="w-full md:w-auto bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 shadow-sm transition-all font-medium text-sm"><Plus className="w-5 h-5" /> رفع مستند</button>)}
                </div>
                {isUploadingTemplate && (
                    <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setIsUploadingTemplate(false)}>
                        <div className="bg-white p-6 rounded-xl shadow-2xl w-full max-w-md border border-slate-100 animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
                            <div className="flex justify-between items-center mb-4"><h3 className="font-bold text-lg text-slate-800">رفع نموذج جديد</h3><button onClick={() => setIsUploadingTemplate(false)} className="p-1 hover:bg-slate-100 rounded-full"><X className="w-5 h-5 text-slate-400" /></button></div>
                            <div className="space-y-5">
                                <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">التصنيف</label><div className="relative"><input list="cat-options" type="text" className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500" placeholder="اختر أو اكتب اسم التصنيف..." value={uploadCategory} onChange={e => setUploadCategory(e.target.value)} autoFocus /><datalist id="cat-options">{categories.map(c => <option key={c.id} value={c.name} />)}</datalist><Folder className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" /></div></div>
                                <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">الملف</label><label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer hover:bg-slate-50 hover:border-blue-400 transition-all group"><div className="flex flex-col items-center justify-center pt-5 pb-6"><div className="p-3 bg-blue-50 text-blue-500 rounded-full mb-3 group-hover:scale-110 transition-transform"><Upload className="w-6 h-6" /></div><p className="text-sm text-slate-600 font-medium">انقر لاختيار ملف</p><p className="text-xs text-slate-400 mt-1">DOCX, PDF, PPTX, XLSX</p></div><input type="file" className="hidden" onChange={handleTemplateUpload} accept=".docx,.pdf,.pptx,.xlsx" /></label></div>
                            </div>
                        </div>
                    </div>
                )}
                {templates.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-64 text-slate-400 border-2 border-dashed border-slate-200 rounded-2xl"><Library className="w-12 h-12 mb-3 opacity-20" /><p>لم يتم رفع أي نماذج بعد.</p></div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
                        {templates.map(temp => (
                            <div key={temp.id} className="bg-white border border-slate-200 rounded-xl p-5 hover:shadow-lg hover:border-blue-200 transition-all group relative flex flex-col">
                                <div className="flex items-start justify-between mb-4"><div className={`w-12 h-12 rounded-xl flex items-center justify-center shadow-sm ${temp.name.endsWith('pdf') ? 'bg-red-50 text-red-500' : temp.name.match(/xls|csv/) ? 'bg-green-50 text-green-600' : temp.name.match(/ppt/) ? 'bg-orange-50 text-orange-500' : 'bg-blue-50 text-blue-600'}`}><FileText className="w-6 h-6" /></div><div className="flex flex-col items-end"><span className="bg-slate-100 text-slate-600 text-[10px] font-bold px-2 py-1 rounded-md uppercase tracking-wide max-w-[100px] truncate">{temp.category}</span></div></div>
                                <h4 className="font-bold text-slate-800 text-sm mb-1 truncate leading-snug" title={temp.name}>{temp.name}</h4><p className="text-xs text-slate-400 mb-5 font-medium">{(temp.size / 1024).toFixed(0)} KB</p>
                                <div className="mt-auto flex items-center gap-2"><button onClick={() => downloadAttachment(temp)} className="flex-1 bg-slate-50 hover:bg-blue-600 hover:text-white text-slate-600 text-xs py-2 rounded-lg font-bold flex items-center justify-center gap-2 transition-all"><Download className="w-3.5 h-3.5" /> تحميل</button>{currentUser.role === 'admin' && (<button onClick={() => handleDeleteTemplate(temp.id)} className="p-2 bg-white border border-slate-200 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors" title="حذف"><Trash2 className="w-3.5 h-3.5" /></button>)}</div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        )}

        {view === 'performance' && currentUser.role === 'admin' && (
            <div className="flex-1 overflow-auto p-4 md:p-8 bg-slate-50/50">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {calculatePerformance().map(stat => (
                        <div key={stat.name} className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
                            <div className="flex items-center justify-between mb-4"><h3 className="font-bold text-lg text-slate-800">{stat.name}</h3><div className="p-2 bg-blue-50 rounded-lg text-blue-600"><TrendingUp className="w-5 h-5" /></div></div>
                            <div className="grid grid-cols-2 gap-4 mb-6"><div><p className="text-xs text-slate-500 uppercase font-semibold">الردود</p><p className="text-2xl font-bold text-slate-700">{stat.responses}</p></div><div><p className="text-xs text-slate-500 uppercase font-semibold">المهام المنجزة</p><p className="text-2xl font-bold text-green-600">{stat.completedTasks}</p></div><div><p className="text-xs text-slate-500 uppercase font-semibold">متوسط الجودة</p><div className="flex items-center gap-1"><p className={`text-2xl font-bold ${stat.avgQuality > 80 ? 'text-green-600' : stat.avgQuality > 50 ? 'text-yellow-600' : 'text-red-600'}`}>{stat.avgQuality}%</p></div></div><div><p className="text-xs text-slate-500 uppercase font-semibold">متوسط السرعة</p><p className="text-2xl font-bold text-slate-700">{stat.avgTimeHours} س</p></div></div>
                            <div className="border-t pt-4"><p className="text-xs text-slate-500 mb-2">تحليل النبرة</p><div className="flex h-2 rounded-full overflow-hidden bg-slate-100">{Object.entries(stat.sentimentCounts).map(([sent, count], i) => { const colors = { Positive: 'bg-green-400', Neutral: 'bg-gray-300', Negative: 'bg-red-400', Defensive: 'bg-orange-400', Helpful: 'bg-blue-400' }; const width = (count / stat.responses) * 100; return <div key={sent} className={colors[sent] || 'bg-gray-200'} style={{ width: `${width}%` }} title={`${sent}: ${count}`} /> })}</div></div>
                        </div>
                    ))}
                </div>
            </div>
        )}

        {view === 'settings' && currentUser.role === 'admin' && (
            <div className="flex-1 p-4 md:p-8 bg-slate-50/50">
                <div className="max-w-4xl mx-auto bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                    <h2 className="font-bold text-lg mb-4">إضافة عضو فريق</h2>
                    <div className="flex flex-col md:flex-row gap-3 mb-6"><input className="flex-1 border p-2 rounded" placeholder="الاسم" value={newStaffName} onChange={e => setNewStaffName(e.target.value)} /><input className="flex-1 border p-2 rounded" placeholder="البريد الإلكتروني" value={newStaffEmail} onChange={e => setNewStaffEmail(e.target.value)} /><input className="flex-1 border p-2 rounded" placeholder="كلمة المرور" value={newStaffPassword} onChange={e => setNewStaffPassword(e.target.value)} /><input className="flex-1 border p-2 rounded" placeholder="المسمى الوظيفي" value={newStaffRole} onChange={e => setNewStaffRole(e.target.value)} /><button onClick={handleAddStaff} className="bg-blue-600 text-white px-4 rounded py-2 md:py-0"><Plus /></button></div>
                    <div className="space-y-2">{staff.map(s => (<div key={s.id} className="flex justify-between p-3 border rounded hover:bg-slate-50"><div><span className="font-bold">{s.name}</span> <span className="text-slate-500 text-sm">({s.role}) - {s.email}</span></div><button onClick={() => handleRemoveStaff(s.id)} className="text-red-400"><Trash2 className="w-4 h-4" /></button></div>))}</div>
                </div>
            </div>
        )}
      </div>

      {activeTicket && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/20 backdrop-blur-sm transition-all" onClick={() => setActiveTicket(null)}>
          <div className="w-full max-w-3xl bg-white h-full md:h-full shadow-2xl overflow-y-auto flex flex-col" onClick={e => e.stopPropagation()}>
             <div className="px-6 py-4 border-b border-slate-200 flex justify-between items-start sticky top-0 bg-white z-10">
                <div><h2 dir="auto" className="text-xl font-bold text-slate-800 mb-1">{activeTicket.topic}</h2><p className="text-sm text-slate-500">من: {activeTicket.sender}</p></div>
                <button onClick={() => setActiveTicket(null)} className="p-2 hover:bg-slate-100 rounded-full"><X className="w-5 h-5" /></button>
             </div>
             <div className="p-6 space-y-8 flex-1">
                <div className="flex flex-wrap gap-2">{Object.keys(STATUSES).map(s => (<button key={s} onClick={() => updateTicket(activeTicket.id, { status: s })} className={`px-3 py-1 rounded text-xs font-bold ${activeTicket.status === s ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{STATUSES[s].label}</button>))}</div>
                <div className="bg-blue-50 p-4 rounded-xl border border-blue-100"><h4 className="font-bold text-blue-800 mb-2">ملخص الذكاء الاصطناعي</h4><p dir="auto" className="text-sm text-slate-700">{activeTicket.summary}</p><div className="mt-3 flex flex-wrap gap-2">{activeTicket.recommendedActions?.map((a, i) => <span key={i} className="bg-white text-blue-600 px-2 py-1 rounded text-xs border border-blue-200">{a}</span>)}</div></div>
                {activeTicket.attachments?.length > 0 && (<div className="border-t border-slate-100 pt-6"><h4 className="font-bold text-slate-800 mb-4 flex items-center gap-2"><Paperclip className="w-4 h-4" />المرفقات ({activeTicket.attachments.length})</h4><div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{activeTicket.attachments.map((att, i) => (<div key={i} className="flex items-center gap-3 p-3 border border-slate-200 rounded-lg"><div className="w-10 h-10 bg-slate-100 rounded flex items-center justify-center flex-shrink-0 text-slate-400 font-bold text-xs">{att.type.includes('image') ? 'صورة' : 'مستند'}</div><div className="overflow-hidden"><p className="text-sm font-medium text-slate-700 truncate">{att.name}</p><p className="text-xs text-slate-500">{att.sizeWarning ? 'الملف كبير جداً' : 'محفوظ في النظام'}</p></div>{att.data && (<button onClick={() => { const win = window.open(); win.document.write(`<img src="data:${att.type};base64,${att.data}" style="max-width:100%">`); }} className="mr-auto text-blue-600 hover:underline text-xs">عرض</button>)}</div>))}</div></div>)}
                <div className="border-t border-slate-100 pt-6"><h4 className="font-bold text-slate-800 mb-4 flex items-center gap-2"><MessageSquare className="w-4 h-4" />الرد الذكي (مكتب سعادة الوزير)</h4><div className="bg-slate-50 p-4 rounded-xl border border-slate-200"><div className="flex gap-2 mb-3 overflow-x-auto pb-2">{['acknowledge', 'approve', 'request_info', 'decline'].map((intent) => (<button key={intent} onClick={() => setReplyIntent(intent)} className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-all flex-shrink-0 ${replyIntent === intent ? 'bg-blue-600 text-white shadow-sm' : 'bg-white text-slate-600 border border-slate-200 hover:border-blue-400'}`}>{intent === 'acknowledge' && '👀 استلام'}{intent === 'approve' && '✅ موافقة'}{intent === 'request_info' && '❓ استفسار'}{intent === 'decline' && '❌ اعتذار'}</button>))}<button onClick={handleSmartReply} disabled={isDrafting} className="mr-auto bg-gradient-to-r from-blue-600 to-purple-600 text-white px-4 py-1.5 rounded-full text-xs font-bold hover:shadow-lg transition-all flex items-center gap-1 disabled:opacity-70 flex-shrink-0">{isDrafting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3 text-yellow-300" />} إنشاء</button></div>{replyDraft && (<div className="relative mt-3"><textarea dir="auto" readOnly value={replyDraft} className="w-full h-32 p-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 resize-none" /><button onClick={() => navigator.clipboard.writeText(replyDraft)} className="absolute top-2 left-2 p-1.5 bg-slate-100 hover:bg-slate-200 rounded text-slate-500 transition-colors" title="نسخ"><Copy className="w-3.5 h-3.5" /></button></div>)}</div></div>
                <div><h3 className="font-bold text-lg flex items-center gap-2 mb-4"><CheckSquare className="w-5 h-5" /> المهام والتعيينات</h3>{currentUser.role === 'admin' && (<div className="bg-slate-50 p-4 rounded-xl border border-slate-200 mb-4"><div className="flex flex-col gap-3"><input value={newTaskDesc} onChange={e => setNewTaskDesc(e.target.value)} placeholder="وصف المهمة" className="w-full border p-2 rounded text-sm" /><div className="flex flex-col sm:flex-row gap-2 items-center"><select value={newTaskAssignee} onChange={e => setNewTaskAssignee(e.target.value)} className="border p-2 rounded text-sm w-full sm:flex-1"><option value="">تعيين إلى...</option>{staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select><input type="date" value={newTaskDue} onChange={e => setNewTaskDue(e.target.value)} className="border p-2 rounded text-sm w-full sm:w-auto" /><label className="p-2 bg-white border border-slate-200 rounded cursor-pointer hover:bg-slate-50 relative"><Paperclip className="w-4 h-4 text-slate-500" /><input type="file" className="hidden" multiple onChange={handleNewTaskFiles} />{newTaskFiles.length > 0 && <span className="absolute -top-1 -right-1 w-3 h-3 bg-blue-500 rounded-full border-2 border-white" />}</label><button onClick={addTask} className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-bold w-full sm:w-auto">تعيين</button></div>{newTaskFiles.length > 0 && (<div className="flex gap-2 flex-wrap">{newTaskFiles.map((f, i) => (<span key={i} className="bg-white border border-slate-200 text-xs px-2 py-1 rounded flex items-center gap-1">{f.name} <button onClick={() => setNewTaskFiles(prev => prev.filter((_, idx) => idx !== i))}><X className="w-3 h-3" /></button></span>))}</div>)}</div></div>)}<div className="space-y-4">{activeTicket.tasks?.map((task) => (<div key={task.id} className="border border-slate-200 rounded-xl overflow-hidden"><div className="bg-white p-4 flex justify-between items-start border-b border-slate-50"><div><div className="flex items-center gap-2 mb-1"><span className={`w-2 h-2 rounded-full ${task.status === 'completed' ? 'bg-green-500' : 'bg-orange-500'}`} /><p className="font-medium text-slate-800">{task.description}</p></div><div className="flex items-center gap-3 text-xs text-slate-500"><span className="flex items-center gap-1"><User className="w-3 h-3" /> {staff.find(s => s.id === task.assigneeId)?.name || 'Unknown'}</span><span className={`flex items-center gap-1 ${new Date(task.dueDate) < new Date() && task.status !== 'completed' ? 'text-red-500 font-bold' : ''}`}><Calendar className="w-3 h-3" /> {task.dueDate}</span></div>{task.attachments && task.attachments.length > 0 && (<div className="flex gap-2 mt-2">{task.attachments.map((att, i) => (<button key={i} onClick={() => downloadAttachment(att)} className="text-xs bg-slate-50 px-2 py-1 rounded border border-slate-200 flex items-center gap-1 hover:bg-slate-100"><Paperclip className="w-3 h-3" /> {att.name}</button>))}</div>)}</div><div className="text-xs text-slate-400" title="تاريخ التعيين">{task.createdAt ? new Date(task.createdAt).toLocaleDateString('ar-EG') : 'غير معروف'}</div></div><div className="bg-slate-50 p-4 space-y-3">{task.responses?.map((resp, idx) => (<div key={idx} className="flex gap-3"><div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-xs mt-1 flex-shrink-0">{staff.find(s => s.id === task.assigneeId)?.name[0] || 'U'}</div><div className="flex-1 min-w-0"><div className="bg-white p-3 rounded-lg rounded-tr-none border border-slate-200 shadow-sm"><p className="text-sm text-slate-700 mb-2 break-words">{resp.text}</p>{resp.attachments && resp.attachments.length > 0 && (<div className="flex gap-2 mb-2 flex-wrap">{resp.attachments.map((att, i) => (<button key={i} onClick={() => downloadAttachment(att)} className="text-xs bg-slate-50 px-2 py-1 rounded border border-slate-200 flex items-center gap-1 hover:bg-slate-100"><Paperclip className="w-3 h-3" /> {att.name}</button>))}</div>)}{resp.analysis && (<div className="flex items-center gap-2 pt-2 border-t border-slate-100 flex-wrap"><span className={`text-[10px] px-2 py-0.5 rounded font-bold ${resp.analysis.qualityScore > 70 ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>جودة: {resp.analysis.qualityScore}</span><span className="text-[10px] text-slate-400 uppercase tracking-wider">{resp.analysis.sentiment}</span>{resp.analysis.feedback && <span className="text-[10px] text-slate-400 truncate max-w-[150px]">{resp.analysis.feedback}</span>}</div>)}</div><span className="text-[10px] text-slate-400 mr-1">{resp.timestamp ? new Date(resp.timestamp).toLocaleDateString('ar-EG') : ''}</span></div></div>))}<div className="mt-3">{responseFiles[task.id]?.length > 0 && (<div className="flex gap-2 mb-2 flex-wrap">{responseFiles[task.id].map((f, i) => (<span key={i} className="bg-white border border-slate-200 text-xs px-2 py-1 rounded flex items-center gap-1">{f.name} <button onClick={() => setResponseFiles(prev => ({...prev, [task.id]: prev[task.id].filter((_, x) => x !== i)}))}><X className="w-3 h-3" /></button></span>))}</div>)}<div className="flex gap-2"><input placeholder="اكتب رداً أو تحديثاً..." className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" value={taskResponseDrafts[task.id] || ''} onChange={e => setTaskResponseDrafts(prev => ({ ...prev, [task.id]: e.target.value }))} /><label className="p-2 bg-white border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50"><Paperclip className="w-4 h-4 text-slate-500" /><input type="file" className="hidden" multiple onChange={(e) => handleResponseFiles(e, task.id)} /></label><button onClick={() => submitTaskResponse(task.id)} disabled={analyzingResponseId === task.id} className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded-lg">{analyzingResponseId === task.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}</button></div></div></div></div>))} {(!activeTicket.tasks || activeTicket.tasks.length === 0) && <p className="text-sm text-slate-400 italic text-center py-4">لم يتم تعيين مهام مصغرة بعد.</p>}</div></div>
                <div className="pt-12 pb-6 flex justify-center">
                   {currentUser.role === 'admin' && <button onClick={() => deleteTicket(activeTicket.id)} className="text-red-500 text-sm hover:underline flex items-center gap-1"><Trash2 className="w-3 h-3" /> حذف التذكرة</button>}
                </div>
             </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
```