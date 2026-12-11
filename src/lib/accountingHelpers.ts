import { supabase } from './supabase';

// ============================================
// FORMAT CURRENCY
// ============================================
export const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(Math.abs(amount));
};

export const formatNumber = (amount: number) => {
  return new Intl.NumberFormat('id-ID').format(amount);
};

// ============================================
// COMPANY SUFFIX
// ============================================
export const getCompanySuffix = (_companyId: number): string => {
  const suffixMap: Record<number, string> = {
    1: 'A',
    2: 'B',
    3: 'C',
  };
  return suffixMap[_companyId] || 'A';
};

// ============================================
// VOUCHER CODE (MANUAL)
// ============================================
export const generateVoucherCode = async (_companyId: number, projectCode: string, date: Date): Promise<string> => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const base = `${year}/${month}/${projectCode}`;
  
  const { data } = await supabase
    .from('payment_requests')
    .select('voucher_no')
    .ilike('voucher_no', `${base}/%`)
    .order('voucher_no', { ascending: false })
    .limit(1);
  
  let lastNumber = 0;
  if (data && data.length > 0 && data[0].voucher_no) {
    const parts = data[0].voucher_no.split('/');
    const lastPart = parts[parts.length - 1];
    lastNumber = parseInt(lastPart) || 0;
  }
  
  const nextNumber = (lastNumber + 1).toString().padStart(3, '0');
  return `${base}/${nextNumber}`;
};

// ============================================
// PROJECT BUDGET
// ============================================
export const checkProjectBudget = async (projectId: number, amount: number) => {
  const { data: project, error } = await supabase
    .from('projects')
    .select('id, name, budget, spent')
    .eq('id', projectId)
    .single();
  
  if (error || !project) return { sufficient: false, message: 'Proyek tidak ditemukan', remaining: 0 };
  
  if (project.budget === 0) {
    return {
      sufficient: true,
      remaining: Infinity,
      budget: 0,
      spent: project.spent,
      message: '✅ Budget tidak terbatas (unlimited)'
    };
  }
  
  const remaining = project.budget - project.spent;
  const sufficient = remaining >= amount;
  return {
    sufficient,
    remaining,
    budget: project.budget,
    spent: project.spent,
    message: sufficient ? 'Budget cukup' : `Budget tidak cukup (sisa ${formatCurrency(remaining)})`
  };
};

export const updateProjectSpent = async (projectId: number, amount: number) => {
  const { data: project } = await supabase
    .from('projects')
    .select('spent')
    .eq('id', projectId)
    .single();
  
  if (!project) return false;
  
  const newSpent = (project.spent || 0) + amount;
  const { error } = await supabase
    .from('projects')
    .update({ spent: newSpent })
    .eq('id', projectId);
  
  return !error;
};

// ============================================
// GET DEFAULT ACCOUNT — UPDATED UNTUK COA ACCUBOOKS
// ============================================
export const getDefaultAccount = async (companyId: number, type: string) => {
  const suffix = getCompanySuffix(companyId);
  
  // Mapping disesuaikan dengan COA aktual AccuBooks
  const mapping: Record<string, string> = {
    // === ASET ===
    receivable: '1111',        // Piutang Usaha
    ppn_in: '1131',           // PPN Masukan
    pph23_prepaid: '1132',    // PPh 23 Dibayar Dimuka
    cash: '1101',             // Kas
    
    // === BANK ===
    bank_mandiri: '1102-01',
    bank_bca: '1102-02',
    bank_bri: '1102-03',
    bank_bsi: '1102-04',
    bank_bni: '1102-05',
    bank_other: '1102-07',
    
    // === LIABILITAS ===
    payable: '2102',          // ✅ FIX: Utang Usaha (bukan 2101 = Utang Bank)
    ppn_out: '2111',          // ✅ FIX: Utang PPN Keluaran
    pph21: '2112',            // ✅ FIX: Utang PPh 21
    pph23: '2113',            // ✅ FIX: Utang PPh 23
    pph25: '2114',            // ✅ FIX: Utang PPh 25
    
    // === EKUITAS ===
    capital: '3101',          // Modal Disetor
    retained_earnings: '3102',// Laba Ditahan
    
    // === PENDAPATAN ===
    revenue: '4101',          // Pendapatan Jasa Event
    revenue_other: '4102',    // Pendapatan Lain-lain
    revenue_interest: '4103', // Pendapatan Bunga Bank
    
    // === BEBAN ===
    expense_salary: '5100',      // Beban Gaji Pokok (baru)
    expense_thr: '5101',         // Beban THR
    expense_pph21: '5104',       // Beban Tunjangan PPh 21
    expense_rent: '5105',        // ✅ FIX: Beban Sewa
    expense_electricity: '5106', // ✅ FIX: Beban Listrik
    expense_fuel: '5111',        // Beban BBM
    expense_toll: '5112',        // Beban Tol & Parkir
    expense_depreciation: '5118',// ✅ FIX: Beban Penyusutan
  };

  // 1. Coba cari berdasarkan kode spesifik
  if (mapping[type]) {
    const baseCode = mapping[type];
    const { data, error } = await supabase
      .from('coa')
      .select('id, code, name, type')
      .eq('company_id', companyId)
      .eq('code', baseCode)
      .eq('suffix', suffix)
      .eq('is_active', true)
      .maybeSingle();

    if (!error && data) {
      return data;
    }

    // 🔥 FALLBACK 1: coba tanpa filter is_active (untuk akun lama)
    const { data: fallbackInactive } = await supabase
      .from('coa')
      .select('id, code, name, type')
      .eq('company_id', companyId)
      .eq('code', baseCode)
      .eq('suffix', suffix)
      .maybeSingle();

    if (fallbackInactive) {
      console.warn(`⚠️ Akun "${type}" (${baseCode}) ditemukan tapi tidak aktif. Menggunakan: ${fallbackInactive.code} - ${fallbackInactive.name}`);
      return fallbackInactive;
    }

    // 🔥 FALLBACK 2: coba tanpa suffix
    const { data: fallbackNoSuffix } = await supabase
      .from('coa')
      .select('id, code, name, type')
      .eq('company_id', companyId)
      .eq('code', baseCode)
      .maybeSingle();

    if (fallbackNoSuffix) {
      console.warn(`⚠️ Akun "${type}" (${baseCode}) ditemukan tanpa suffix ${suffix}. Menggunakan: ${fallbackNoSuffix.code} - ${fallbackNoSuffix.name}`);
      return fallbackNoSuffix;
    }
  }

  // 2. Fallback: cari berdasarkan tipe COA
  const coaTypeMap: Record<string, string> = {
    receivable: 'asset',
    ppn_in: 'asset',
    pph23_prepaid: 'asset',
    cash: 'asset',
    bank_mandiri: 'asset',
    bank_bca: 'asset',
    bank_bri: 'asset',
    bank_bsi: 'asset',
    bank_bni: 'asset',
    payable: 'liability',
    ppn_out: 'liability',
    pph21: 'liability',
    pph23: 'liability',
    pph25: 'liability',
    capital: 'equity',
    retained_earnings: 'equity',
    revenue: 'revenue',
    revenue_other: 'revenue',
    revenue_interest: 'revenue',
    expense_salary: 'expense',
    expense_rent: 'expense',
    expense_electricity: 'expense',
    expense_depreciation: 'expense',
  };

  const targetType = coaTypeMap[type];
  if (targetType) {
    let nameFilter = '';
    if (type === 'ppn_out') nameFilter = 'ppn keluaran';
    else if (type === 'ppn_in') nameFilter = 'ppn masukan';
    else if (type === 'payable') nameFilter = 'utang usaha';
    else if (type === 'receivable') nameFilter = 'piutang usaha';

    let query = supabase
      .from('coa')
      .select('id, code, name, type')
      .eq('company_id', companyId)
      .eq('type', targetType)
      .eq('suffix', suffix)
      .eq('is_active', true);

    if (nameFilter) {
      query = query.ilike('name', `%${nameFilter}%`);
    }

    const { data } = await query.order('code').limit(1);

    if (data && data.length > 0) {
      console.warn(`⚠️ Akun "${type}" tidak ditemukan dengan kode ${mapping[type]}. Menggunakan fallback: ${data[0].code} - ${data[0].name}`);
      return data[0];
    }
  }

  console.error(
    `❌ Akun dengan tipe "${type}" tidak ditemukan untuk company ${companyId}.\n` +
    `Kode yang dicari: ${mapping[type] || '-'}\n` +
    `Suffix: ${suffix}\n\n` +
    `Silakan tambahkan akun di Chart of Accounts.`
  );
  return null;
};

// ============================================
// GET ACCOUNTS BY TYPE
// ============================================
export const getBankAccounts = async (companyId: number) => {
  try {
    const suffix = getCompanySuffix(companyId);
    
    const { data, error } = await supabase
      .from('coa')
      .select('id, code, name, account_number')
      .eq('company_id', companyId)
      .eq('suffix', suffix)
      .eq('is_active', true)
      .eq('type', 'asset')
      .order('code');
    
    if (error) {
      console.error('Error getBankAccounts:', error);
      return [];
    }
    
    let bankAccounts = data || [];
    
    const filtered = bankAccounts.filter(acc => 
      acc.name.toLowerCase().includes('bank') || 
      acc.name.toLowerCase().includes('kas')
    );
    
    return filtered.length > 0 ? filtered : bankAccounts;
  } catch (err) {
    console.error('Error getBankAccounts:', err);
    return [];
  }
};

export const getExpenseAccounts = async (companyId: number) => {
  const { data, error } = await supabase
    .from('coa')
    .select('id, code, name, type')
    .eq('company_id', companyId)
    .in('type', ['expense', 'asset'])
    .eq('is_active', true)
    .order('code');
  
  if (error) return [];
  return data || [];
};

export const getLiabilityAccounts = async (companyId: number) => {
  const { data, error } = await supabase
    .from('coa')
    .select('id, code, name, type')
    .eq('company_id', companyId)
    .eq('type', 'liability')
    .eq('is_active', true)
    .order('code');
  
  if (error) return [];
  return data || [];
};

export const getAllAccounts = async (companyId: number) => {
  const { data, error } = await supabase
    .from('coa')
    .select('id, code, name, type')
    .eq('company_id', companyId)
    .eq('is_active', true)
    .order('code');
  
  if (error) return [];
  return data || [];
};

// ============================================
// JOURNAL FUNCTIONS
// ============================================
async function getNextJournalNumber(companyId: number, year: number): Promise<number> {
  const prefix = `JU-${year}-`;
  const { data } = await supabase
    .from('journals')
    .select('journal_number')
    .ilike('journal_number', `${prefix}%`)
    .order('journal_number', { ascending: false })
    .limit(1);
  
  if (!data || data.length === 0) return 1;
  const lastNumber = parseInt(data[0].journal_number.replace(prefix, ''));
  return isNaN(lastNumber) ? 1 : lastNumber + 1;
}

export const createAccrualJournal = async (
  companyId: number,
  date: string,
  description: string,
  voucherNo: string,
  debitAccountId: number,
  creditAccountId: number,
  amount: number,
  _projectId?: number
) => {
  const { data: debitAcc } = await supabase
    .from('coa')
    .select('code, name')
    .eq('id', debitAccountId)
    .single();
  const { data: creditAcc } = await supabase
    .from('coa')
    .select('code, name')
    .eq('id', creditAccountId)
    .single();
  
  if (!debitAcc || !creditAcc) throw new Error('Akun tidak ditemukan');
  
  const year = new Date(date).getFullYear();
  const count = await getNextJournalNumber(companyId, year);
  const journalNumber = `JU-${year}-${String(count).padStart(4, '0')}`;
  
  const { data: journal, error: jError } = await supabase
    .from('journals')
    .insert({
      company_id: companyId,
      journal_number: journalNumber,
      journal_date: date,
      description: `Accrual: ${description} (${voucherNo})`,
      status: 'posted',
      posted_by: 'system',
      posted_at: new Date().toISOString(),
    })
    .select()
    .single();
  
  if (jError) throw jError;
  
  const lines = [
    { journal_id: journal.id, coa_id: debitAccountId, account_code: debitAcc.code, account_name: debitAcc.name, debit: amount, credit: 0 },
    { journal_id: journal.id, coa_id: creditAccountId, account_code: creditAcc.code, account_name: creditAcc.name, debit: 0, credit: amount }
  ];
  
  const { error: lError } = await supabase.from('journal_lines').insert(lines);
  if (lError) throw lError;
  
  return journal.id;
};

export const createPaymentJournal = async (
  companyId: number,
  date: string,
  description: string,
  voucherNo: string,
  liabilityAccountId: number,
  bankAccountId: number,
  amount: number,
  _projectId?: number
) => {
  const { data: liabilityAcc } = await supabase
    .from('coa')
    .select('code, name')
    .eq('id', liabilityAccountId)
    .single();
  const { data: bankAcc } = await supabase
    .from('coa')
    .select('code, name')
    .eq('id', bankAccountId)
    .single();
  
  if (!liabilityAcc || !bankAcc) throw new Error('Akun tidak ditemukan');
  
  const year = new Date(date).getFullYear();
  const count = await getNextJournalNumber(companyId, year);
  const journalNumber = `JU-${year}-${String(count).padStart(4, '0')}`;
  
  const { data: journal, error: jError } = await supabase
    .from('journals')
    .insert({
      company_id: companyId,
      journal_number: journalNumber,
      journal_date: date,
      description: `Pembayaran: ${description} (${voucherNo})`,
      status: 'posted',
      posted_by: 'system',
      posted_at: new Date().toISOString(),
    })
    .select()
    .single();
  
  if (jError) throw jError;
  
  const lines = [
    { journal_id: journal.id, coa_id: liabilityAccountId, account_code: liabilityAcc.code, account_name: liabilityAcc.name, debit: amount, credit: 0 },
    { journal_id: journal.id, coa_id: bankAccountId, account_code: bankAcc.code, account_name: bankAcc.name, debit: 0, credit: amount }
  ];
  
  const { error: lError } = await supabase.from('journal_lines').insert(lines);
  if (lError) throw lError;
  
  return journal.id;
};

export const createGeneralJournal = async (
  companyId: number,
  date: string,
  description: string,
  reference: string,
  referenceType: string,
  referenceId: number,
  entries: Array<{
    account_id: number;
    account_code: string;
    account_name: string;
    debit: number;
    credit: number;
  }>,
  projectId?: number
): Promise<number | null> => {
  try {
    const totalDebit = entries.reduce((sum, e) => sum + e.debit, 0);
    const totalCredit = entries.reduce((sum, e) => sum + e.credit, 0);
    
    if (Math.abs(totalDebit - totalCredit) > 1) {
      throw new Error(`Total Debit (${totalDebit}) != Total Kredit (${totalCredit})`);
    }

    const year = new Date(date).getFullYear();
    const prefix = `JU-${year}-`;
    const { data: lastJournal } = await supabase
      .from('journals')
      .select('journal_number')
      .ilike('journal_number', `${prefix}%`)
      .order('created_at', { ascending: false })
      .limit(1);
    
    let sequence = 1;
    if (lastJournal && lastJournal.length > 0) {
      const lastNumber = parseInt(lastJournal[0].journal_number.replace(prefix, ''));
      sequence = isNaN(lastNumber) ? 1 : lastNumber + 1;
    }
    const journalNumber = `${prefix}${String(sequence).padStart(4, '0')}`;

    const { data: journal, error: jError } = await supabase
      .from('journals')
      .insert({
        company_id: companyId,
        journal_number: journalNumber,
        journal_date: date,
        description: description,
        reference: reference,
        reference_type: referenceType,
        reference_id: referenceId,
        project_id: projectId || null,
        status: 'posted',
        posted_by: 'system',
        posted_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (jError) throw jError;

    const lines = entries.map(entry => ({
      journal_id: journal.id,
      coa_id: entry.account_id,
      account_code: entry.account_code,
      account_name: entry.account_name,
      debit: entry.debit,
      credit: entry.credit,
    }));

    const { error: lError } = await supabase.from('journal_lines').insert(lines);
    if (lError) throw lError;

    console.log(`✅ Jurnal ${journalNumber} dibuat: ${description}`);
    return journal.id;
  } catch (error) {
    console.error('Error creating journal:', error);
    return null;
  }
};

// ============================================
// PAYMENT LOG
// ============================================
export const addPaymentLog = async (requestId: number, oldStatus: string, newStatus: string, notes: string) => {
  const { data: user } = await supabase.auth.getUser();
  const email = user.user?.email || 'system';
  
  await supabase.from('payment_request_logs').insert({
    request_id: requestId,
    old_status: oldStatus,
    new_status: newStatus,
    changed_by: email,
    notes: notes,
  });
};

// ============================================
// CREATE CUSTOMER / VENDOR / PROJECT
// ============================================
export const createCustomerIfNotExist = async (
  companyId: number,
  name: string,
  email?: string,
  phone?: string,
  address?: string
) => {
  const { data: existing } = await supabase
    .from('contacts')
    .select('id')
    .eq('company_id', companyId)
    .eq('type', 'customer')
    .eq('name', name)
    .maybeSingle();
  
  if (existing) return existing.id;
  
  const { data: newCustomer, error } = await supabase
    .from('contacts')
    .insert({
      company_id: companyId,
      name: name,
      type: 'customer',
      email: email || null,
      phone: phone || null,
      address: address || null,
      balance: 0,
    })
    .select()
    .single();
  
  if (error) throw error;
  return newCustomer.id;
};

export const createVendorIfNotExist = async (
  companyId: number,
  name: string,
  npwp?: string,
  address?: string,
  phone?: string,
  email?: string,
  bank_name?: string,
  bank_account?: string
) => {
  const { data: existing } = await supabase
    .from('vendors')
    .select('id')
    .eq('company_id', companyId)
    .eq('name', name)
    .maybeSingle();
  
  if (existing) return existing.id;
  
  const { data: newVendor, error } = await supabase
    .from('vendors')
    .insert({
      company_id: companyId,
      name: name,
      npwp: npwp || null,
      address: address || null,
      phone: phone || null,
      email: email || null,
      bank_name: bank_name || null,
      bank_account: bank_account || null,
      payment_term: 30,
    })
    .select()
    .single();
  
  if (error) throw error;
  return newVendor.id;
};

// ============================================
// GENERATE INVOICE NO
// ============================================
export const generateInvoiceNo = async (
  companyId: number,
  date: Date,
  projectCode: string | null = null
): Promise<string> => {
  const { data: company } = await supabase
    .from('companies')
    .select('code')
    .eq('id', companyId)
    .single();
  
  const companyCode = company?.code || 'INV';

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');

  const projectPart = projectCode || 'GENERAL';

  const pattern = `${companyCode}/INV/${year}/${month}/${projectPart}/%`;
  const { data: lastInvoice } = await supabase
    .from('invoices')
    .select('invoice_number')
    .eq('company_id', companyId)
    .like('invoice_number', pattern)
    .order('invoice_number', { ascending: false })
    .limit(1);

  let lastNumber = 0;
  if (lastInvoice && lastInvoice.length > 0) {
    const parts = lastInvoice[0].invoice_number.split('/');
    const lastPart = parts[parts.length - 1];
    lastNumber = parseInt(lastPart) || 0;
  }

  const nextNumber = (lastNumber + 1).toString().padStart(3, '0');

  return `${companyCode}/INV/${year}/${month}/${projectPart}/${nextNumber}`;
};

// ============================================
// GENERATE VOUCHER NO (SEQUENCE)
// ============================================
export const generateVoucherNumber = async (
  companyId: number,
  prefix: string
): Promise<string> => {
  let { data: seq } = await supabase
    .from('voucher_sequences')
    .select('last_number')
    .eq('company_id', companyId)
    .eq('prefix', prefix)
    .single();

  if (!seq) {
    const { data: newSeq } = await supabase
      .from('voucher_sequences')
      .insert({ company_id: companyId, prefix, last_number: 0 })
      .select()
      .single();
    seq = newSeq;
  }

  const nextNumber = (seq.last_number || 0) + 1;

  await supabase
    .from('voucher_sequences')
    .update({ last_number: nextNumber, updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('prefix', prefix);

  const formatted = String(nextNumber).padStart(3, '0');
  return `${prefix}/${formatted}`;
};

export const previewVoucherNo = async (
  companyId: number,
  date: Date,
  projectCode: string | null = null
): Promise<string> => {
  const { data, error } = await supabase.rpc('preview_voucher_no', {
    p_company_id: companyId,
    p_date: date.toISOString().split('T')[0],
    p_project_code: projectCode,
  });
  if (error) throw new Error(error.message);
  return data;
};

export const createProjectIfNotExist = async (
  companyId: number,
  code: string,
  name: string,
  budget: number
) => {
  const { data: existing } = await supabase
    .from('projects')
    .select('id')
    .eq('company_id', companyId)
    .eq('code', code)
    .maybeSingle();
  
  if (existing) return existing.id;
  
  const { data: newProject, error } = await supabase
    .from('projects')
    .insert({
      company_id: companyId,
      code: code.toUpperCase(),
      name: name,
      budget: budget,
      spent: 0,
      status: 'active',
    })
    .select()
    .single();
  
  if (error) throw error;
  return newProject.id;
};

// ============================================
// CREATE PAYROLL JOURNAL
// ============================================
export const createPayrollJournal = async (
  companyId: number,
  payroll: any,
  createdBy: string = 'system'
): Promise<number | null> => {
  try {
    const coaMap: Record<string, string> = {
      beban_gaji_pokok: '5100',
      beban_tunjangan: '5101',
      beban_bpjs_kes: '5103',
      beban_bpjs_tk: '5104',
      beban_tunjangan_pph21: '5104',
      utang_bpjs_kes: '2102',
      utang_bpjs_tk: '2103',
      utang_pph21: '2112',
      kas: '1102-01',
    };

    const getAccountId = async (code: string): Promise<number | null> => {
      const { data } = await supabase
        .from('coa')
        .select('id')
        .eq('company_id', companyId)
        .eq('code', code)
        .eq('is_active', true)
        .single();
      return data?.id || null;
    };

    const getAccountDetails = async (id: number) => {
      const { data } = await supabase
        .from('coa')
        .select('code, name')
        .eq('id', id)
        .single();
      return data || { code: '', name: '' };
    };

    const bebanGajiPokokId = await getAccountId(coaMap.beban_gaji_pokok);
    const bebanTunjanganId = await getAccountId(coaMap.beban_tunjangan);
    const bebanBpjsKesId = await getAccountId(coaMap.beban_bpjs_kes);
    const bebanBpjsTkId = await getAccountId(coaMap.beban_bpjs_tk);
    const bebanTunjanganPph21Id = await getAccountId(coaMap.beban_tunjangan_pph21);
    const utangBpjsKesId = await getAccountId(coaMap.utang_bpjs_kes);
    const utangBpjsTkId = await getAccountId(coaMap.utang_bpjs_tk);
    const utangPph21Id = await getAccountId(coaMap.utang_pph21);
    const kasId = await getAccountId(coaMap.kas);

    if (!bebanGajiPokokId || !bebanTunjanganId || !bebanBpjsKesId || !bebanBpjsTkId ||
        !bebanTunjanganPph21Id || !utangBpjsKesId || !utangBpjsTkId || !utangPph21Id || !kasId) {
      console.error('❌ COA untuk payroll tidak lengkap');
      return null;
    }

    const debitAcc = await getAccountDetails(bebanGajiPokokId);
    const tunjanganAcc = await getAccountDetails(bebanTunjanganId);
    const bpjsKesAcc = await getAccountDetails(bebanBpjsKesId);
    const bpjsTkAcc = await getAccountDetails(bebanBpjsTkId);
    const tunjanganPph21Acc = await getAccountDetails(bebanTunjanganPph21Id);
    const utangBpjsKesAcc = await getAccountDetails(utangBpjsKesId);
    const utangBpjsTkAcc = await getAccountDetails(utangBpjsTkId);
    const utangPph21Acc = await getAccountDetails(utangPph21Id);
    const kasAcc = await getAccountDetails(kasId);

    const entries: any[] = [];

    entries.push({
      account_id: bebanGajiPokokId,
      account_code: debitAcc.code,
      account_name: debitAcc.name,
      debit: payroll.gaji_pokok,
      credit: 0,
    });

    if (payroll.tunjangan_lainnya > 0) {
      entries.push({
        account_id: bebanTunjanganId,
        account_code: tunjanganAcc.code,
        account_name: tunjanganAcc.name,
        debit: payroll.tunjangan_lainnya,
        credit: 0,
      });
    }

    if (payroll.bpjs_kesehatan > 0) {
      entries.push({
        account_id: bebanBpjsKesId,
        account_code: bpjsKesAcc.code,
        account_name: bpjsKesAcc.name,
        debit: payroll.bpjs_kesehatan,
        credit: 0,
      });
    }

    if (payroll.bpjs_tk > 0) {
      entries.push({
        account_id: bebanBpjsTkId,
        account_code: bpjsTkAcc.code,
        account_name: bpjsTkAcc.name,
        debit: payroll.bpjs_tk,
        credit: 0,
      });
    }

    if (payroll.tunjangan_pph21 > 0) {
      entries.push({
        account_id: bebanTunjanganPph21Id,
        account_code: tunjanganPph21Acc.code,
        account_name: tunjanganPph21Acc.name,
        debit: payroll.tunjangan_pph21,
        credit: 0,
      });
    }

    entries.push({
      account_id: kasId,
      account_code: kasAcc.code,
      account_name: kasAcc.name,
      debit: 0,
      credit: payroll.gaji_bersih,
    });

    if (payroll.bpjs_kesehatan > 0) {
      entries.push({
        account_id: utangBpjsKesId,
        account_code: utangBpjsKesAcc.code,
        account_name: utangBpjsKesAcc.name,
        debit: 0,
        credit: payroll.bpjs_kesehatan,
      });
    }

    if (payroll.bpjs_tk > 0) {
      entries.push({
        account_id: utangBpjsTkId,
        account_code: utangBpjsTkAcc.code,
        account_name: utangBpjsTkAcc.name,
        debit: 0,
        credit: payroll.bpjs_tk,
      });
    }

    if (payroll.potongan_pph21 > 0) {
      entries.push({
        account_id: utangPph21Id,
        account_code: utangPph21Acc.code,
        account_name: utangPph21Acc.name,
        debit: 0,
        credit: payroll.potongan_pph21,
      });
    }

    const description = `Payroll ${payroll.employee_name || 'Karyawan'} - ${payroll.period.slice(0, 7)}`;
    const reference = `PAY-${payroll.id}-${Date.now()}`;

    const journalId = await createGeneralJournal(
      companyId,
      new Date().toISOString().split('T')[0],
      description,
      reference,
      'PAYROLL',
      payroll.id,
      entries
    );

    return journalId;
  } catch (error) {
    console.error('Error creating payroll journal:', error);
    return null;
  }
};
