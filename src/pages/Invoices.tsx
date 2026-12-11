import { useState, useEffect, useMemo } from 'react';
import { Plus, Search, Eye, Send, DollarSign, Clock, CheckCircle, Download, X, Trash2, User, FolderOpen, Edit, FileText, Undo2 } from 'lucide-react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useCompany } from '../contexts/CompanyContext';
import { useAuth } from '../contexts/AuthContext';
import { 
  formatCurrency, 
  createGeneralJournal,
  getDefaultAccount,
  createCustomerIfNotExist,
  createProjectIfNotExist,
  getBankAccounts,
  generateInvoiceNo,
  getCompanySuffix
} from '../lib/accountingHelpers';
import { generateInvoiceHTML } from '../lib/invoiceTemplate';
import { generateKwitansiHTML } from '../lib/kwitansiTemplate';
import AgingModal from '../components/AgingModal';
import { getTemplateFields, getTemplateOptions, getTemplateLabel } from '../components/InvoiceFormFields';
import SearchableSelect from '../components/SearchableSelect';

type Invoice = {
  id: number;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  customer_id: number;
  customer_name: string;
  project_id: number | null;
  bank_account_id: number | null;
  subtotal: number;
  ppn: number;
  total: number;
  status: string;
  notes: string;
  paid_amount: number;
  last_payment_date: string;
  template: string;
  include_ppn: boolean;
  include_pph: boolean;
  ppn_amount: number;
  pph_amount: number;
};

type InvoiceItem = {
  id?: number;
  description: string;
  quantity: number;
  unit_price: number;
  discount: number;
  amount: number;
  meta?: any;
};

type Customer = {
  id: number;
  name: string;
  type: string;
  email: string;
  address: string;
  phone: string;
};

type Project = {
  id: number;
  code: string;
  name: string;
  budget: number;
  spent: number;
};

type BankAccount = {
  id: number;
  code: string;
  name: string;
  account_number?: string;
};

export default function Invoices() {
  const navigate = useNavigate();
  const { currentCompany } = useCompany();
  const { user } = useAuth();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [showModal, setShowModal] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showAgingModal, setShowAgingModal] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [paymentMethod, setPaymentMethod] = useState('transfer');
  const [selectedBankId, setSelectedBankId] = useState(0);
  
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: '', email: '', phone: '', address: '' });
  
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [newProject, setNewProject] = useState({ code: '', name: '', budget: 0 });
  
  const [selectedTemplate, setSelectedTemplate] = useState('general');
  const [includePpn, setIncludePpn] = useState(false);
  const [includePph, setIncludePph] = useState(false);
  
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingInvoiceId, setEditingInvoiceId] = useState<number | null>(null);
  const [invoiceItems, setInvoiceItems] = useState<InvoiceItem[]>([]);
  
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [downloadInvoice, setDownloadInvoice] = useState<Invoice | null>(null);
  const [downloadType, setDownloadType] = useState<'invoice' | 'kwitansi'>('invoice');
  const [showSignature, setShowSignature] = useState(true);
  
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return now.toISOString().slice(0, 7);
  });
  
  const [formData, setFormData] = useState({
    customer_id: 0,
    customer_name: '',
    invoice_date: new Date().toISOString().split('T')[0],
    due_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    project_id: null as number | null,
    bank_account_id: null as number | null,
    notes: '',
    items: [{ description: '', quantity: 1, unit_price: 0, discount: 0, amount: 0, meta: {} }] as InvoiceItem[],
  });
  
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);

  const suffix = currentCompany ? getCompanySuffix(currentCompany.id) : 'A';
  const isMMC = suffix === 'B';

  // 🆕 Options untuk SearchableSelect
  const projectOptions = useMemo(() =>
    projects.map(p => ({
      value: p.id,
      label: `${p.code} - ${p.name}`,
    })),
    [projects]
  );

  const bankOptions = useMemo(() =>
    bankAccounts.map(bank => ({
      value: bank.id,
      label: `${bank.code} - ${bank.name}${bank.account_number ? ` (${bank.account_number})` : ''}`,
    })),
    [bankAccounts]
  );

  useEffect(() => {
    if (!isMMC && selectedTemplate !== 'general') {
      setSelectedTemplate('general');
    }
  }, [isMMC]);

  useEffect(() => {
    if (currentCompany?.id) {
      fetchInvoices();
      fetchCustomers();
      fetchProjects();
      fetchBankAccounts();
    }
  }, [currentCompany, selectedMonth]);

  const fetchInvoices = async () => {
    if (!currentCompany?.id) return;
    setLoading(true);
    
    const [year, month] = selectedMonth.split('-').map(Number);
    const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month, 0).getDate();
    const endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    
    const { data } = await supabase
      .from('invoices')
      .select('*')
      .eq('company_id', currentCompany.id)
      .gte('invoice_date', startDate)
      .lte('invoice_date', endDate)
      .order('created_at', { ascending: false });
    setInvoices(data || []);
    setLoading(false);
  };

  const fetchCustomers = async () => {
    if (!currentCompany?.id) return;
    const { data } = await supabase
      .from('contacts')
      .select('id, name, type, email, address, phone')
      .eq('company_id', currentCompany.id)
      .eq('type', 'customer')
      .order('name');
    setCustomers(data || []);
  };

  const fetchProjects = async () => {
    if (!currentCompany?.id) return;
    const { data } = await supabase
      .from('projects')
      .select('*')
      .eq('company_id', currentCompany.id)
      .eq('status', 'active');
    setProjects(data || []);
  };

  const fetchBankAccounts = async () => {
    if (!currentCompany?.id) return;
    const banks = await getBankAccounts(currentCompany.id);
    setBankAccounts(banks);
  };

  const loadInvoiceForEdit = async (invoiceId: number) => {
    if (!currentCompany?.id) return;
    try {
      const { data: invoice, error: invError } = await supabase
        .from('invoices')
        .select('*')
        .eq('id', invoiceId)
        .single();
      if (invError) throw invError;
      if (!invoice) return;

      const { data: items, error: itemsError } = await supabase
        .from('invoice_items')
        .select('*')
        .eq('invoice_id', invoiceId);
      if (itemsError) throw itemsError;

      setFormData({
        customer_id: invoice.customer_id,
        customer_name: invoice.customer_name || '',
        invoice_date: invoice.invoice_date,
        due_date: invoice.due_date,
        project_id: invoice.project_id,
        bank_account_id: invoice.bank_account_id || null,
        notes: invoice.notes || '',
        items: items && items.length > 0 ? items.map((item: any) => ({
          description: item.description || item.meta?.description || '',
          quantity: item.quantity || 1,
          unit_price: item.unit_price || 0,
          discount: item.discount || 0,
          amount: item.amount || 0,
          meta: item.meta || {},
        })) : [{ description: '', quantity: 1, unit_price: 0, discount: 0, amount: 0, meta: {} }],
      });

      setCustomerSearch(invoice.customer_name || '');
      setSelectedTemplate(invoice.template || 'general');
      setIncludePpn(invoice.include_ppn || false);
      setIsEditMode(true);
      setEditingInvoiceId(invoiceId);
      setShowModal(true);
    } catch (error) {
      console.error('Error loading invoice for edit:', error);
      alert('Gagal memuat data invoice');
    }
  };

  const filteredCustomers = customers.filter(c =>
    c.name.toLowerCase().includes(customerSearch.toLowerCase())
  );

  const updateItemMeta = (index: number, fieldKey: string, value: any) => {
    const newItems = [...formData.items];
    const item = newItems[index];
    if (!item.meta) item.meta = {};
    item.meta[fieldKey] = value;

    if (fieldKey === 'description') {
      item.description = value;
    }

    if (selectedTemplate === 'general') {
      const qty = parseFloat(item.meta.quantity) || 1;
      const price = parseFloat(item.meta.unit_price) || 0;
      const disc = parseFloat(item.meta.discount) || 0;
      item.amount = (qty * price) - disc;
      item.quantity = qty;
      item.unit_price = price;
      item.discount = disc;
    } else if (selectedTemplate === 'a') {
      const hargaRitase = parseFloat(item.meta.harga_ritase) || 0;
      const hargaMultiDrop = parseFloat(item.meta.harga_multi_drop) || 0;
      item.amount = hargaRitase + hargaMultiDrop;
      item.quantity = 1;
      item.unit_price = item.amount;
    } else if (selectedTemplate === 'b') {
      const hargaRitase = parseFloat(item.meta.harga_ritase) || 0;
      item.amount = hargaRitase;
      item.quantity = 1;
      item.unit_price = item.amount;
    } else if (selectedTemplate === 'c') {
      const harga = parseFloat(item.meta.harga) || 0;
      item.amount = harga;
      item.quantity = 1;
      item.unit_price = item.amount;
    } else if (selectedTemplate === 'd') {
      const hargaRitase = parseFloat(item.meta.harga_ritase) || 0;
      const hargaMultiDrop = parseFloat(item.meta.harga_multi_drop) || 0;
      const reimburse = parseFloat(item.meta.reimburse_unloading) || 0;
      item.amount = hargaRitase + hargaMultiDrop + reimburse;
      item.quantity = 1;
      item.unit_price = item.amount;
    }

    setFormData({ ...formData, items: newItems });
  };

  const addItem = () => {
    const fields = getTemplateFields(selectedTemplate);
    const newMeta: any = {};
    fields.forEach(f => { newMeta[f.key] = ''; });
    setFormData({
      ...formData,
      items: [...formData.items, { 
        description: '',
        quantity: 1, 
        unit_price: 0, 
        discount: 0, 
        amount: 0, 
        meta: newMeta 
      }]
    });
  };

  const removeItem = (index: number) => {
    if (formData.items.length > 1) {
      const newItems = formData.items.filter((_, i) => i !== index);
      setFormData({ ...formData, items: newItems });
    }
  };

  const calculateTotals = () => {
    const subtotal = formData.items.reduce((sum, item) => sum + (item.amount || 0), 0);
    const ppnRate = currentCompany?.id === 1 ? 0.11 : 0.011;
    const ppn = includePpn ? Math.round(subtotal * ppnRate) : 0;
    return { subtotal, ppn, total: subtotal + ppn };
  };

  const { subtotal, ppn, total } = calculateTotals();

  const handleCreateCustomer = async () => {
    if (!newCustomer.name) {
      alert('Nama customer wajib diisi');
      return;
    }
    try {
      const customerId = await createCustomerIfNotExist(
        currentCompany!.id,
        newCustomer.name,
        newCustomer.email,
        newCustomer.phone,
        newCustomer.address
      );
      await fetchCustomers();
      setFormData({ ...formData, customer_id: customerId, customer_name: newCustomer.name });
      setCustomerSearch(newCustomer.name);
      setShowNewCustomerModal(false);
      setNewCustomer({ name: '', email: '', phone: '', address: '' });
      alert('Customer berhasil ditambahkan');
    } catch (error) {
      alert('Gagal menambahkan customer');
    }
  };

  const handleCreateProject = async () => {
    if (!newProject.code || !newProject.name) {
      alert('Kode dan nama proyek wajib diisi');
      return;
    }
    try {
      const projectId = await createProjectIfNotExist(
        currentCompany!.id,
        newProject.code,
        newProject.name,
        newProject.budget
      );
      await fetchProjects();
      setFormData({ ...formData, project_id: projectId });
      setShowNewProjectModal(false);
      setNewProject({ code: '', name: '', budget: 0 });
      alert('Proyek berhasil ditambahkan');
    } catch (error) {
      alert('Gagal menambahkan proyek');
    }
  };

  const handleViewDetail = async (invoice: Invoice) => {
    setSelectedInvoice(invoice);
    const { data } = await supabase
      .from('invoice_items')
      .select('*')
      .eq('invoice_id', invoice.id);
    setInvoiceItems(data || []);
    setShowDetailModal(true);
  };

  const handleSaveInvoice = async () => {
    if (!formData.customer_id || formData.items.length === 0) {
      alert('Lengkapi customer dan minimal 1 item');
      return;
    }

    const templateHasDescription = selectedTemplate === 'general';

    if (templateHasDescription) {
      const emptyDesc = formData.items.some(item => {
        const desc = item.description || item.meta?.description || '';
        return desc.trim() === '';
      });
      if (emptyDesc) {
        alert('Semua item harus memiliki deskripsi!');
        return;
      }
    }

    if (!currentCompany?.id) return;

    const itemsToInsert = formData.items.map(item => ({
      description: item.description || item.meta?.description || '',
      quantity: item.quantity || 1,
      unit_price: item.unit_price || 0,
      discount: item.discount || 0,
      amount: item.amount || 0,
      meta: item.meta || {},
    }));

    console.log('📝 Items to save:', itemsToInsert);

    if (isEditMode && editingInvoiceId) {
      const { error: updateError } = await supabase
        .from('invoices')
        .update({
          invoice_date: formData.invoice_date,
          due_date: formData.due_date,
          customer_id: formData.customer_id,
          customer_name: formData.customer_name,
          project_id: formData.project_id,
          bank_account_id: formData.bank_account_id,
          subtotal: subtotal,
          ppn: ppn,
          total: total,
          notes: formData.notes,
          template: selectedTemplate,
          include_ppn: includePpn,
          ppn_amount: includePpn ? ppn : 0,
        })
        .eq('id', editingInvoiceId);

      if (updateError) {
        alert('Gagal update invoice: ' + updateError.message);
        return;
      }

      await supabase
        .from('invoice_items')
        .delete()
        .eq('invoice_id', editingInvoiceId);

      for (const item of itemsToInsert) {
        await supabase.from('invoice_items').insert([{
          invoice_id: editingInvoiceId,
          description: item.description,
          quantity: item.quantity,
          unit_price: item.unit_price,
          discount: item.discount,
          amount: item.amount,
          meta: item.meta,
        }]);
      }

      alert('Invoice berhasil diupdate');
      setIsEditMode(false);
      setEditingInvoiceId(null);
    } else {
      const projectCode = formData.project_id 
        ? projects.find(p => p.id === formData.project_id)?.code || null
        : null;
      const invoiceNumber = await generateInvoiceNo(
        currentCompany.id,
        new Date(formData.invoice_date),
        projectCode
      );

      const { data: invoiceData, error: invoiceError } = await supabase
        .from('invoices')
        .insert([{
          company_id: currentCompany.id,
          invoice_number: invoiceNumber,
          invoice_date: formData.invoice_date,
          due_date: formData.due_date,
          customer_id: formData.customer_id,
          customer_name: formData.customer_name,
          project_id: formData.project_id,
          bank_account_id: formData.bank_account_id,
          subtotal: subtotal,
          ppn: ppn,
          total: total,
          status: 'draft',
          notes: formData.notes,
          created_by: user?.email,
          paid_amount: 0,
          template: selectedTemplate,
          include_ppn: includePpn,
          include_pph: false,
          ppn_amount: includePpn ? ppn : 0,
          pph_amount: 0,
        }])
        .select();

      if (invoiceError) {
        alert('Gagal membuat invoice: ' + invoiceError.message);
        return;
      }

      const invoiceId = invoiceData[0].id;

      for (const item of itemsToInsert) {
        await supabase.from('invoice_items').insert([{
          invoice_id: invoiceId,
          description: item.description,
          quantity: item.quantity,
          unit_price: item.unit_price,
          discount: item.discount,
          amount: item.amount,
          meta: item.meta,
        }]);
      }

      alert('Invoice berhasil dibuat');
    }

    setShowModal(false);
    resetForm();
    fetchInvoices();
  };

  const resetForm = () => {
    setFormData({
      customer_id: 0,
      customer_name: '',
      invoice_date: new Date().toISOString().split('T')[0],
      due_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      project_id: null,
      bank_account_id: null,
      notes: '',
      items: [{ description: '', quantity: 1, unit_price: 0, discount: 0, amount: 0, meta: {} }],
    });
    setCustomerSearch('');
    setSelectedTemplate('general');
    setIncludePpn(false);
    setIncludePph(false);
    setIsEditMode(false);
    setEditingInvoiceId(null);
  };

    const handleVerifyInvoice = async (invoice: Invoice) => {
    try {
      const receivableAcc = await getDefaultAccount(currentCompany!.id, 'receivable');
      const revenueAcc = await getDefaultAccount(currentCompany!.id, 'revenue');
      const ppnOutAcc = await getDefaultAccount(currentCompany!.id, 'ppn_out');
      
      // 🔥 VALIDASI 1: akun wajib harus ada
      if (!receivableAcc || !revenueAcc) {
        alert(
          `❌ Akun tidak ditemukan!\n\n` +
          `Piutang Usaha (1111): ${receivableAcc ? '✅' : '❌'}\n` +
          `Pendapatan (4101): ${revenueAcc ? '✅' : '❌'}\n\n` +
          `Periksa Chart of Accounts company "${currentCompany?.name}".`
        );
        return;
      }

      // 🔥 VALIDASI 2: PPN Keluaran harus ada jika invoice punya PPN
      if (invoice.ppn > 0 && !ppnOutAcc) {
        alert(
          `❌ Akun PPN Keluaran tidak ditemukan!\n\n` +
          `Invoice: ${invoice.invoice_number}\n` +
          `PPN: ${formatCurrency(invoice.ppn)}\n\n` +
          `Periksa Chart of Accounts — akun "Utang PPN Keluaran" (kode 2111) harus ada dan aktif.\n\n` +
          `Verifikasi dibatalkan.`
        );
        return;
      }

      const entries: Array<{
        account_id: number;
        account_code: string;
        account_name: string;
        debit: number;
        credit: number;
      }> = [
        { account_id: receivableAcc.id, account_code: receivableAcc.code, account_name: receivableAcc.name, debit: invoice.total, credit: 0 },
        { account_id: revenueAcc.id, account_code: revenueAcc.code, account_name: revenueAcc.name, debit: 0, credit: invoice.subtotal },
      ];
      
      if (invoice.ppn > 0 && ppnOutAcc) {
        entries.push({ 
          account_id: ppnOutAcc.id, 
          account_code: ppnOutAcc.code, 
          account_name: ppnOutAcc.name, 
          debit: 0, 
          credit: invoice.ppn 
        });
      }

      // 🔥 VALIDASI 3: balance check
      const totalDebit = entries.reduce((s, e) => s + e.debit, 0);
      const totalCredit = entries.reduce((s, e) => s + e.credit, 0);

      if (Math.abs(totalDebit - totalCredit) > 1) {
        alert(
          `❌ Jurnal tidak balance!\n\n` +
          `Invoice: ${invoice.invoice_number}\n` +
          `Debit:  ${formatCurrency(totalDebit)}\n` +
          `Kredit: ${formatCurrency(totalCredit)}\n` +
          `Selisih: ${formatCurrency(Math.abs(totalDebit - totalCredit))}\n\n` +
          `Kemungkinan akun COA belum lengkap. Periksa:\n` +
          `- Piutang Usaha (1111)\n` +
          `- Pendapatan (4101)\n` +
          `- PPN Keluaran (2111)`
        );
        return;
      }

      const journalId = await createGeneralJournal(
        currentCompany!.id,
        invoice.invoice_date,
        'Penjualan invoice ' + invoice.invoice_number + ' - ' + invoice.customer_name,
        invoice.invoice_number,
        'INVOICE',
        invoice.id,
        entries,
        invoice.project_id || undefined
      );

      if (!journalId) {
        alert('❌ Gagal membuat jurnal. Cek console untuk detail.');
        return;
      }

      const { error } = await supabase
        .from('invoices')
        .update({ status: 'verified' })
        .eq('id', invoice.id);

      if (error) throw error;

      alert('✅ Invoice berhasil diverifikasi');
      fetchInvoices();
    } catch (error) {
      console.error('Error:', error);
      alert('❌ Gagal verifikasi: ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  };

  const handleReverseVerify = async (invoice: Invoice) => {
    if (user?.role !== 'super_admin') {
      alert('⚠️ Hanya Super Admin yang bisa membatalkan verifikasi!');
      return;
    }

    if (!confirm(`Yakin ingin membatalkan verifikasi invoice ${invoice.invoice_number}?\n\nJurnal yang terkait akan dihapus.`)) {
      return;
    }

    try {
      const { data: journals, error: jError } = await supabase
        .from('journals')
        .select('id')
        .eq('reference_type', 'INVOICE')
        .eq('reference_id', invoice.id);

      if (jError) throw jError;

      if (journals && journals.length > 0) {
        const journalIds = journals.map(j => j.id);
        
        const { error: linesError } = await supabase
          .from('journal_lines')
          .delete()
          .in('journal_id', journalIds);
        
        if (linesError) throw linesError;

        const { error: deleteError } = await supabase
          .from('journals')
          .delete()
          .in('id', journalIds);
        
        if (deleteError) throw deleteError;

        console.log(`🗑️ ${journalIds.length} jurnal dihapus untuk invoice ${invoice.id}`);
      }

      const { error: updateError } = await supabase
        .from('invoices')
        .update({ 
          status: 'draft'
        })
        .eq('id', invoice.id);

      if (updateError) throw updateError;

      alert(`✅ Verifikasi invoice ${invoice.invoice_number} berhasil dibatalkan!\nStatus kembali ke DRAFT.`);
      fetchInvoices();

    } catch (error) {
      console.error('Error reverse verify:', error);
      alert('❌ Gagal membatalkan verifikasi: ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  };

  const handleDeleteInvoice = async (invoice: Invoice) => {
    if (invoice.status !== 'draft') {
      alert('Hanya invoice status draft yang bisa dihapus!');
      return;
    }

    if (!confirm(`Yakin ingin menghapus invoice ${invoice.invoice_number}?\n\nTindakan ini tidak dapat dibatalkan.`)) {
      return;
    }

    try {
      const { error: itemsError } = await supabase
        .from('invoice_items')
        .delete()
        .eq('invoice_id', invoice.id);

      if (itemsError) throw itemsError;

      const { error: invoiceError } = await supabase
        .from('invoices')
        .delete()
        .eq('id', invoice.id);

      if (invoiceError) throw invoiceError;

      alert(`✅ Invoice ${invoice.invoice_number} berhasil dihapus!`);
      fetchInvoices();
    } catch (error) {
      console.error('Error deleting invoice:', error);
      alert('❌ Gagal menghapus invoice: ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  };

  const handleOpenPaymentModal = (invoice: Invoice) => {
    setSelectedInvoice(invoice);
    const remaining = invoice.total - (invoice.paid_amount || 0);
    setPaymentAmount(remaining.toString());
    setSelectedBankId(invoice.bank_account_id || 0);
    setIncludePph(false);
    setShowPaymentModal(true);
  };

  const handleRecordPayment = async () => {
    if (!selectedInvoice) return;
    
    const amount = parseInt(paymentAmount);
    if (isNaN(amount) || amount <= 0) {
      alert('Masukkan jumlah pembayaran yang valid');
      return;
    }
    
    let bankAccountId = selectedInvoice.bank_account_id;
    if (!bankAccountId) {
      bankAccountId = selectedBankId;
    }
    
    if (!bankAccountId) {
      alert('Pilih akun bank/kas (invoice tidak memiliki rekening default)');
      return;
    }
    
    const bankAccount = bankAccounts.find(b => b.id === bankAccountId);
    if (!bankAccount) {
      alert('Akun bank tidak ditemukan');
      return;
    }
    
    const currentPaid = selectedInvoice.paid_amount || 0;
    const newPaid = currentPaid + amount;
    const newStatus = newPaid >= selectedInvoice.total ? 'paid' : 'partial';
    
    const receivableAcc = await getDefaultAccount(currentCompany!.id, 'receivable');
    if (!receivableAcc) {
      alert('Akun piutang tidak ditemukan');
      return;
    }
    
    const entries: any[] = [];

    if (includePph) {
      const pphAmount = Math.round(amount * 0.02);
      const bankAmount = amount - pphAmount;

      const { data: pphAccounts } = await supabase
        .from('coa')
        .select('id, code, name, type')
        .eq('company_id', currentCompany!.id)
        .eq('is_active', true)
        .or('name.ilike.%PPh 23 Dibayar Dimuka%,name.ilike.%PPh 23%,name.ilike.%Pajak Penghasilan 23%')
        .in('type', ['asset', 'tax'])
        .limit(1);

      let pphPrepaidAcc = pphAccounts && pphAccounts.length > 0 ? pphAccounts[0] : null;

      if (!pphPrepaidAcc) {
        const { data: fallbackAccounts } = await supabase
          .from('coa')
          .select('id, code, name')
          .eq('company_id', currentCompany!.id)
          .eq('is_active', true)
          .or('name.ilike.%PPh 23 Dibayar Dimuka%,name.ilike.%PPh 23%,name.ilike.%Pajak Penghasilan 23%')
          .limit(1);
        pphPrepaidAcc = fallbackAccounts && fallbackAccounts.length > 0 ? fallbackAccounts[0] : null;
      }

      if (!pphPrepaidAcc) {
        const { data: codeAccounts } = await supabase
          .from('coa')
          .select('id, code, name')
          .eq('company_id', currentCompany!.id)
          .eq('is_active', true)
          .in('code', ['1232', '1232-01', '1213', '1132'])
          .limit(1);
        pphPrepaidAcc = codeAccounts && codeAccounts.length > 0 ? codeAccounts[0] : null;
      }

      if (!pphPrepaidAcc) {
        alert('Akun PPh 23 (PPh 23 Dibayar Dimuka) tidak ditemukan di COA.');
        return;
      }

      entries.push({
        account_id: bankAccount.id,
        account_code: bankAccount.code,
        account_name: bankAccount.name,
        debit: bankAmount,
        credit: 0,
      });

      entries.push({
        account_id: pphPrepaidAcc.id,
        account_code: pphPrepaidAcc.code,
        account_name: pphPrepaidAcc.name,
        debit: pphAmount,
        credit: 0,
      });

      entries.push({
        account_id: receivableAcc.id,
        account_code: receivableAcc.code,
        account_name: receivableAcc.name,
        debit: 0,
        credit: amount,
      });

    } else {
      entries.push({
        account_id: bankAccount.id,
        account_code: bankAccount.code,
        account_name: bankAccount.name,
        debit: amount,
        credit: 0,
      });
      entries.push({
        account_id: receivableAcc.id,
        account_code: receivableAcc.code,
        account_name: receivableAcc.name,
        debit: 0,
        credit: amount,
      });
    }

    const journalId = await createGeneralJournal(
      currentCompany!.id,
      paymentDate,
      `Penerimaan pembayaran dari ${selectedInvoice.customer_name} untuk invoice ${selectedInvoice.invoice_number}`,
      selectedInvoice.invoice_number,
      'INVOICE_PAYMENT',
      selectedInvoice.id,
      entries,
      selectedInvoice.project_id || undefined
    );

    if (!journalId) {
      alert('Gagal membuat jurnal pembayaran');
      return;
    }

    const { error } = await supabase
      .from('invoices')
      .update({ 
        paid_amount: newPaid,
        status: newStatus,
        last_payment_date: paymentDate
      })
      .eq('id', selectedInvoice.id);

    if (error) {
      alert('Gagal mencatat pembayaran');
      return;
    }

    const pphAmount = includePph ? Math.round(amount * 0.02) : 0;
    await supabase.from('invoice_payments').insert([{
      invoice_id: selectedInvoice.id,
      payment_date: paymentDate,
      amount: amount - pphAmount,
      pph_amount: pphAmount,
      payment_method: paymentMethod,
      bank_account_id: bankAccount.id,
      created_by: user?.email,
    }]);

    alert(`Pembayaran ${formatCurrency(amount)} berhasil dicatat${includePph ? ` (PPh 23: ${formatCurrency(pphAmount)})` : ''}`);
    setShowPaymentModal(false);
    setPaymentAmount('');
    setIncludePph(false);
    fetchInvoices();
  };

  const openDownloadModal = (invoice: Invoice, type: 'invoice' | 'kwitansi') => {
    setDownloadInvoice(invoice);
    setDownloadType(type);
    setShowSignature(true);
    setShowDownloadModal(true);
  };

  const handleGenerateDownload = async () => {
    if (!downloadInvoice) return;

    try {
      const { data: items } = await supabase
        .from('invoice_items')
        .select('*')
        .eq('invoice_id', downloadInvoice.id);
      
      const { data: company } = await supabase
        .from('companies')
        .select('*')
        .eq('id', currentCompany?.id)
        .single();
      
      const { data: customer } = await supabase
        .from('contacts')
        .select('*')
        .eq('id', downloadInvoice.customer_id)
        .single();

      let bankAccount = null;
      if (downloadInvoice.bank_account_id) {
        const { data: bankData } = await supabase
          .from('coa')
          .select('id, code, name, account_number')
          .eq('id', downloadInvoice.bank_account_id)
          .single();
        bankAccount = bankData;
      }

      if (!bankAccount) {
        bankAccount = {
          id: 0,
          code: '1102',
          name: company?.bank_name || 'Bank Default',
          account_number: company?.bank_account || '1010000777068'
        };
      }

      let html = '';
      if (downloadType === 'invoice') {
        html = generateInvoiceHTML(
          downloadInvoice, 
          company, 
          customer, 
          items || [],
          bankAccount,
          showSignature
        );
      } else {
        const { data: payments } = await supabase
          .from('invoice_payments')
          .select('*')
          .eq('invoice_id', downloadInvoice.id)
          .order('created_at', { ascending: false })
          .limit(1);
        
        html = generateKwitansiHTML(
          downloadInvoice, 
          company, 
          customer, 
          items || [],
          payments?.[0] || null,
          bankAccount,
          showSignature
        );
      }

      const win = window.open('', '_blank');
      win?.document.write(html);
      win?.document.close();
      setShowDownloadModal(false);
    } catch (error) {
      console.error('Error generating PDF:', error);
      alert('Gagal generate PDF');
    }
  };

  const handleSendEmail = async (invoice: Invoice) => {
    try {
      const { data: customer } = await supabase
        .from('contacts')
        .select('email')
        .eq('id', invoice.customer_id)
        .single();
      
      if (!customer?.email) {
        alert('Customer belum memiliki email');
        return;
      }
      
      const link = `${window.location.origin}/invoices/${invoice.id}`;
      const subject = `Invoice ${invoice.invoice_number} dari ${currentCompany?.name}`;
      const body = `Yth. ${invoice.customer_name},\n\nBerikut invoice Anda.\n\nLink: ${link}\n\nTerima kasih.`;
      
      window.location.href = `mailto:${customer.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    } catch (error) {
      alert('Gagal membuka email client');
    }
  };

  const handleEditInvoice = (invoice: Invoice) => {
    if (invoice.status !== 'draft') {
      alert('Hanya invoice status draft yang bisa diedit');
      return;
    }
    loadInvoiceForEdit(invoice.id);
  };

  const calculateAging = (invoice: Invoice) => {
    const today = new Date();
    const dueDate = new Date(invoice.due_date);
    const diffTime = today.getTime() - dueDate.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (invoice.status === 'paid') return null;
    
    const remaining = invoice.total - (invoice.paid_amount || 0);
    if (remaining <= 0) return null;
    
    let agingCategory = '';
    if (diffDays <= 0) agingCategory = 'Belum Jatuh Tempo';
    else if (diffDays <= 30) agingCategory = '1-30 Hari';
    else if (diffDays <= 60) agingCategory = '31-60 Hari';
    else if (diffDays <= 90) agingCategory = '61-90 Hari';
    else agingCategory = '> 90 Hari';
    
    return {
      customer: invoice.customer_name,
      invoice: invoice.invoice_number,
      dueDate: invoice.due_date,
      remaining: remaining,
      agingCategory: agingCategory,
      diffDays: diffDays,
    };
  };

  const getAgingData = () => {
    const agingData = {
      'Belum Jatuh Tempo': { count: 0, total: 0, items: [] as any[] },
      '1-30 Hari': { count: 0, total: 0, items: [] as any[] },
      '31-60 Hari': { count: 0, total: 0, items: [] as any[] },
      '61-90 Hari': { count: 0, total: 0, items: [] as any[] },
      '> 90 Hari': { count: 0, total: 0, items: [] as any[] },
    };
    
    invoices.forEach(inv => {
      const result = calculateAging(inv);
      if (result && agingData[result.agingCategory]) {
        agingData[result.agingCategory].count++;
        agingData[result.agingCategory].total += result.remaining;
        agingData[result.agingCategory].items.push(result);
      }
    });
    
    return agingData;
  };

  const filteredInvoices = invoices.filter(inv => {
    const matchesSearch = inv.invoice_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         inv.customer_name.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesFilter = filterStatus === 'all' || inv.status === filterStatus;
    return matchesSearch && matchesFilter;
  });

  const getStatusBadge = (status: string) => {
    const badges: Record<string, string> = {
      draft: 'bg-gray-100 text-gray-800',
      sent: 'bg-blue-100 text-blue-800',
      verified: 'bg-green-100 text-green-800',
      partial: 'bg-yellow-100 text-yellow-800',
      paid: 'bg-green-100 text-green-800',
      cancelled: 'bg-red-100 text-red-800',
    };
    return badges[status] || 'bg-gray-100';
  };

  const getStatusLabel = (status: string) => {
    const labels: Record<string, string> = {
      draft: 'Draft',
      sent: 'Terkirim',
      verified: 'Terverifikasi',
      partial: 'Dibayar Sebagian',
      paid: 'Lunas',
      cancelled: 'Dibatalkan',
    };
    return labels[status] || status;
  };

  const stats = {
    total: invoices.length,
    totalAmount: invoices.reduce((sum, inv) => sum + inv.total, 0),
    paid: invoices.filter(i => i.status === 'paid').length,
    pending: invoices.filter(i => i.status === 'sent' || i.status === 'partial' || i.status === 'verified').length,
  };

  const fields = getTemplateFields(selectedTemplate);
  const ppnLabel = currentCompany?.id === 1 ? 'PPN 11%' : 'PPN 1.1%';

  if (!currentCompany) return <div className="flex justify-center py-12">Loading...</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between animate-slide-in-up">
        <div>
          <h1 className="font-display text-3xl font-bold text-text">Invoice Penjualan</h1>
          <p className="text-text-muted mt-1">Kelola faktur penjualan dengan customer</p>
        </div>
        <div className="flex gap-2">
          <button 
            onClick={() => setShowAgingModal(true)}
            className="flex items-center gap-2 px-4 py-2.5 border border-accent text-accent rounded-lg hover:bg-accent/5 transition-colors"
          >
            📊 Aging Report
          </button>
          <button 
            onClick={() => { resetForm(); setShowModal(true); }} 
            className="flex items-center gap-2 px-4 py-2.5 bg-accent hover:bg-accent-hover text-white rounded-lg font-medium shadow-lg shadow-accent/30"
          >
            <Plus className="w-5 h-5" /> Buat Invoice
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-surface rounded-xl border border-border p-4"><p className="text-text-muted text-xs">Total Invoice</p><p className="text-2xl font-bold">{stats.total}</p></div>
        <div className="bg-surface rounded-xl border border-border p-4"><p className="text-text-muted text-xs">Total Amount</p><p className="text-lg font-bold">{formatCurrency(stats.totalAmount)}</p></div>
        <div className="bg-surface rounded-xl border border-border p-4"><p className="text-text-muted text-xs">Lunas</p><p className="text-2xl font-bold">{stats.paid}</p></div>
        <div className="bg-surface rounded-xl border border-border p-4"><p className="text-text-muted text-xs">Pending</p><p className="text-2xl font-bold">{stats.pending}</p></div>
      </div>

      <div className="bg-surface rounded-xl border border-border p-6">
        <div className="flex flex-col md:flex-row gap-4">
          <div>
            <label className="block text-xs font-medium text-text-muted mb-1">Periode</label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-4 py-2.5 border border-border rounded-lg bg-surface focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" />
            <input
              type="text"
              placeholder="Cari invoice..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          <div className="flex gap-2 flex-wrap">
            {['all','draft','sent','verified','partial','paid'].map(s => (
              <button
                key={s}
                onClick={() => setFilterStatus(s)}
                className={`px-3 py-2 rounded-lg text-sm font-medium capitalize ${
                  filterStatus === s
                    ? 'bg-accent text-white'
                    : 'border border-border hover:bg-background'
                }`}
              >
                {s === 'all' ? 'Semua' : getStatusLabel(s)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-surface rounded-xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-background">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-semibold text-text-muted uppercase">No. Invoice</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-text-muted uppercase">Tanggal</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-text-muted uppercase">Customer</th>
                <th className="px-6 py-3 text-right text-xs font-semibold text-text-muted uppercase">Total</th>
                <th className="px-6 py-3 text-center text-xs font-semibold text-text-muted uppercase">Status</th>
                <th className="px-6 py-3 text-right text-xs font-semibold text-text-muted uppercase">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr><td colSpan={6} className="text-center py-8">Loading...</td></tr>
              ) : (
                filteredInvoices.map((invoice) => (
                  <tr key={invoice.id} className="hover:bg-background transition-colors">
                    <td className="px-6 py-4 text-sm font-mono font-semibold">{invoice.invoice_number}</td>
                    <td className="px-6 py-4 text-sm">{invoice.invoice_date}</td>
                    <td className="px-6 py-4 text-sm">{invoice.customer_name}</td>
                    <td className="px-6 py-4 text-right font-mono font-semibold">{formatCurrency(invoice.total)}</td>
                    <td className="px-6 py-4 text-center">
                      <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${getStatusBadge(invoice.status)}`}>
                        {getStatusLabel(invoice.status)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button onClick={() => handleViewDetail(invoice)} className="p-2 text-text-muted hover:text-info hover:bg-info/10 rounded-lg"><Eye className="w-4 h-4" /></button>
                        
                        {invoice.status === 'verified' && user?.role === 'super_admin' && (
                          <button 
                            onClick={() => handleReverseVerify(invoice)}
                            className="p-2 text-text-muted hover:text-orange-600 hover:bg-orange-50 rounded-lg transition-colors"
                            title="Batalkan Verifikasi (Super Admin)"
                          >
                            <Undo2 className="w-4 h-4" />
                          </button>
                        )}

                        {invoice.status === 'draft' && (
                          <button 
                            onClick={() => handleDeleteInvoice(invoice)}
                            className="p-2 text-text-muted hover:text-danger hover:bg-danger/10 rounded-lg transition-colors"
                            title="Hapus Invoice"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                        
                        {invoice.status === 'draft' && (
                          <button onClick={() => handleEditInvoice(invoice)} className="p-2 text-text-muted hover:text-info hover:bg-info/10 rounded-lg"><Edit className="w-4 h-4" /></button>
                        )}
                        {(invoice.status === 'draft' || invoice.status === 'sent') && <button onClick={() => handleVerifyInvoice(invoice)} className="p-2 text-text-muted hover:text-success hover:bg-success/10 rounded-lg"><CheckCircle className="w-4 h-4" /></button>}
                        {invoice.status !== 'paid' && <button onClick={() => handleOpenPaymentModal(invoice)} className="p-2 text-text-muted hover:text-warning hover:bg-warning/10 rounded-lg"><DollarSign className="w-4 h-4" /></button>}
                        
                        <button onClick={() => openDownloadModal(invoice, 'invoice')} className="p-2 text-text-muted hover:text-info hover:bg-info/10 rounded-lg"><Download className="w-4 h-4" /></button>
                        
                        <button onClick={() => handleSendEmail(invoice)} className="p-2 text-text-muted hover:text-success hover:bg-success/10 rounded-lg"><Send className="w-4 h-4" /></button>
                        
                        {(invoice.status === 'verified' || invoice.status === 'partial' || invoice.status === 'paid') && (
                          <button
                            onClick={() => openDownloadModal(invoice, 'kwitansi')}
                            className="p-2 text-text-muted hover:text-purple-600 hover:bg-purple-50 rounded-lg transition-colors"
                            title="Cetak Kwitansi"
                          >
                            🧾
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 overflow-auto">
          <div className="bg-surface rounded-xl p-6 w-full max-w-4xl my-8">
            <div className="flex justify-between items-center mb-4">
              <h2 className="font-display text-xl font-bold">{isEditMode ? 'Edit Invoice' : 'Buat Invoice Baru'}</h2>
              <button onClick={() => { setShowModal(false); resetForm(); }}><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-4">
              <div className="relative">
                <label className="block text-sm font-medium mb-1">Customer *</label>
                <div className="flex gap-2">
                  <div className="flex-1 relative">
                    <input
                      type="text"
                      placeholder="Cari customer..."
                      value={customerSearch}
                      onChange={(e) => { setCustomerSearch(e.target.value); setShowCustomerDropdown(true); }}
                      className="w-full px-4 py-2 border rounded-lg"
                    />
                    {showCustomerDropdown && filteredCustomers.length > 0 && (
                      <div className="absolute z-10 w-full bg-white border rounded-lg mt-1 max-h-48 overflow-auto">
                        {filteredCustomers.map(c => (
                          <button
                            key={c.id}
                            className="w-full text-left px-4 py-2 hover:bg-gray-100"
                            onClick={() => {
                              setFormData({ ...formData, customer_id: c.id, customer_name: c.name });
                              setCustomerSearch(c.name);
                              setShowCustomerDropdown(false);
                            }}
                          >
                            {c.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button onClick={() => setShowNewCustomerModal(true)} className="px-4 py-2 text-accent border border-accent rounded-lg">+ Baru</button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Template Invoice</label>
                  {isMMC ? (
                    <select
                      value={selectedTemplate}
                      onChange={(e) => {
                        const newTemplate = e.target.value;
                        if (newTemplate !== selectedTemplate) {
                          if (confirm('Ganti template akan mereset item yang sudah diisi. Lanjutkan?')) {
                            setSelectedTemplate(newTemplate);
                            const fields = getTemplateFields(newTemplate);
                            const newMeta: any = {};
                            fields.forEach(f => { newMeta[f.key] = ''; });
                            setFormData({
                              ...formData,
                              items: [{ description: '', quantity: 1, unit_price: 0, discount: 0, amount: 0, meta: newMeta }]
                            });
                          }
                        }
                      }}
                      className="w-full px-4 py-2 border rounded-lg"
                    >
                      {getTemplateOptions().map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  ) : (
                    <input type="text" value="General" disabled className="w-full px-4 py-2 border rounded-lg bg-gray-100" />
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={includePpn}
                      onChange={e => setIncludePpn(e.target.checked)}
                    />
                    + {ppnLabel}
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div><label>Tanggal Invoice</label><input type="date" value={formData.invoice_date} onChange={e => setFormData({...formData, invoice_date: e.target.value})} className="w-full px-4 py-2 border rounded-lg" /></div>
                <div><label>Jatuh Tempo</label><input type="date" value={formData.due_date} onChange={e => setFormData({...formData, due_date: e.target.value})} className="w-full px-4 py-2 border rounded-lg" /></div>
              </div>

              <div>
                <label>Proyek (Opsional)</label>
                <div className="flex gap-2">
                  <SearchableSelect
                    options={projectOptions}
                    value={formData.project_id}
                    onChange={(v) => setFormData({...formData, project_id: v ? Number(v) : null})}
                    placeholder="-- Tidak Ada Proyek --"
                    searchPlaceholder="Cari proyek..."
                    clearable
                    className="flex-1"
                  />
                  <button onClick={() => setShowNewProjectModal(true)} className="px-4 py-2 text-accent border border-accent rounded-lg">+ Baru</button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Rekening Bank / Kas *</label>
                <SearchableSelect
                  options={bankOptions}
                  value={formData.bank_account_id}
                  onChange={(v) => setFormData({ ...formData, bank_account_id: Number(v) })}
                  placeholder="-- Pilih Rekening --"
                  searchPlaceholder="Cari rekening..."
                />
                <p className="text-xs text-text-muted mt-1">
                  Rekening ini akan digunakan untuk pembayaran dan muncul di invoice
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Item</label>
                <button onClick={addItem} className="text-sm text-accent mb-2">+ Tambah Item</button>
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full">
                    <thead className="bg-gray-50">
                      <tr>
                        {fields.map(field => (
                          <th key={field.key} className="px-2 py-2 text-left text-xs">
                            {field.label}
                          </th>
                        ))}
                        <th className="px-2 py-2 text-right text-xs">Jumlah</th>
                        <th className="w-10"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {formData.items.map((item, idx) => (
                        <tr key={idx}>
                          {fields.map(field => {
                            const value = item.meta?.[field.key] || '';
                            return (
                              <td key={field.key} className="px-2 py-2">
                                {field.type === 'date' ? (
                                  <input
                                    type="date"
                                    value={value}
                                    onChange={(e) => updateItemMeta(idx, field.key, e.target.value)}
                                    className="w-full px-2 py-1 border rounded text-sm"
                                  />
                                ) : field.type === 'number' ? (
                                  <input
                                    type="number"
                                    placeholder={field.placeholder}
                                    value={value}
                                    onChange={(e) => updateItemMeta(idx, field.key, parseFloat(e.target.value) || 0)}
                                    className="w-full px-2 py-1 border rounded text-sm text-right"
                                  />
                                ) : (
                                  <input
                                    type="text"
                                    placeholder={field.placeholder}
                                    value={value}
                                    onChange={(e) => updateItemMeta(idx, field.key, e.target.value)}
                                    className="w-full px-2 py-1 border rounded text-sm"
                                  />
                                )}
                              </td>
                            );
                          })}
                          <td className="px-2 py-2 text-right text-sm font-mono">
                            {formatCurrency(item.amount || 0)}
                          </td>
                          <td className="px-2 py-2 text-center">
                            <button onClick={() => removeItem(idx)} className="text-danger">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-gray-50">
                      <tr>
                        <td colSpan={fields.length} className="px-2 py-2 text-right font-medium">Subtotal</td>
                        <td className="px-2 py-2 text-right font-mono">{formatCurrency(subtotal)}</td>
                        <td></td>
                      </tr>
                      {includePpn && (
                        <tr>
                          <td colSpan={fields.length} className="px-2 py-2 text-right font-medium">{ppnLabel}</td>
                          <td className="px-2 py-2 text-right font-mono">{formatCurrency(ppn)}</td>
                          <td></td>
                        </tr>
                      )}
                      <tr className="font-bold">
                        <td colSpan={fields.length} className="px-2 py-2 text-right">TOTAL</td>
                        <td className="px-2 py-2 text-right text-accent">{formatCurrency(total)}</td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              <div>
                <label>Catatan</label>
                <textarea rows={2} value={formData.notes} onChange={e => setFormData({...formData, notes: e.target.value})} className="w-full px-4 py-2 border rounded-lg" />
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button onClick={() => { setShowModal(false); resetForm(); }} className="px-4 py-2 border rounded-lg">Batal</button>
              <button onClick={handleSaveInvoice} className="px-4 py-2 bg-accent text-white rounded-lg">
                {isEditMode ? 'Update Invoice' : 'Simpan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPaymentModal && selectedInvoice && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-surface rounded-xl p-6 w-full max-w-md">
            <div className="flex justify-between items-center mb-4">
              <h2 className="font-display text-xl font-bold">Pembayaran Invoice</h2>
              <button onClick={() => setShowPaymentModal(false)} className="text-text-muted hover:text-text">✕</button>
            </div>
            <div className="space-y-4">
              <div><p className="text-sm text-text-muted">No. Invoice</p><p className="font-semibold">{selectedInvoice.invoice_number}</p></div>
              <div><p className="text-sm text-text-muted">Total</p><p className="font-semibold">{formatCurrency(selectedInvoice.total)}</p></div>
              <div><p className="text-sm text-text-muted">Sudah Dibayar</p><p className="font-semibold text-success">{formatCurrency(selectedInvoice.paid_amount || 0)}</p></div>
              <div><p className="text-sm text-text-muted">Sisa</p><p className="font-semibold text-warning">{formatCurrency(selectedInvoice.total - (selectedInvoice.paid_amount || 0))}</p></div>
              <div><label className="block text-sm font-medium mb-1">Jumlah Bayar</label><input type="number" value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)} className="w-full px-4 py-2 border rounded-lg" /></div>
              <div><label className="block text-sm font-medium mb-1">Tanggal Bayar</label><input type="date" value={paymentDate} onChange={e => setPaymentDate(e.target.value)} className="w-full px-4 py-2 border rounded-lg" /></div>
              <div><label className="block text-sm font-medium mb-1">Metode</label>
                <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className="w-full px-4 py-2 border rounded-lg">
                  <option value="transfer">Transfer</option>
                  <option value="cash">Tunai</option>
                  <option value="credit_card">Kartu Kredit</option>
                </select>
              </div>
              <div><label className="block text-sm font-medium mb-1">Akun Bank / Kas</label>
                <select value={selectedBankId} onChange={e => setSelectedBankId(parseInt(e.target.value))} className="w-full px-4 py-2 border rounded-lg">
                  <option value={0}>-- Pilih Akun --</option>
                  {bankAccounts.map(acc => (<option key={acc.id} value={acc.id}>{acc.code} - {acc.name} {acc.account_number ? `(${acc.account_number})` : ''}</option>))}
                </select>
                {selectedInvoice.bank_account_id && (
                  <p className="text-xs text-text-muted mt-1">Default dari invoice: {bankAccounts.find(b => b.id === selectedInvoice.bank_account_id)?.name || '-'}</p>
                )}
              </div>
              <div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includePph}
                    onChange={e => setIncludePph(e.target.checked)}
                  />
                  - Potong PPh 23 (2%)
                </label>
                <p className="text-xs text-text-muted mt-1">PPh 23 akan dipotong dari jumlah pembayaran</p>
              </div>
              <div className="flex justify-end gap-3 mt-6">
                <button onClick={() => setShowPaymentModal(false)} className="px-4 py-2 border rounded-lg">Batal</button>
                <button onClick={handleRecordPayment} className="px-4 py-2 bg-accent text-white rounded-lg">Catat</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showNewCustomerModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-surface rounded-xl p-6 w-full max-w-md">
            <h2 className="font-display text-xl font-bold mb-4">Tambah Customer</h2>
            <div className="space-y-3">
              <input type="text" placeholder="Nama *" value={newCustomer.name} onChange={e => setNewCustomer({...newCustomer, name: e.target.value})} className="w-full px-4 py-2 border rounded-lg" />
              <input type="email" placeholder="Email" value={newCustomer.email} onChange={e => setNewCustomer({...newCustomer, email: e.target.value})} className="w-full px-4 py-2 border rounded-lg" />
              <input type="text" placeholder="Telepon" value={newCustomer.phone} onChange={e => setNewCustomer({...newCustomer, phone: e.target.value})} className="w-full px-4 py-2 border rounded-lg" />
              <textarea placeholder="Alamat" rows={2} value={newCustomer.address} onChange={e => setNewCustomer({...newCustomer, address: e.target.value})} className="w-full px-4 py-2 border rounded-lg" />
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button onClick={() => setShowNewCustomerModal(false)} className="px-4 py-2 border rounded-lg">Batal</button>
              <button onClick={handleCreateCustomer} className="px-4 py-2 bg-accent text-white rounded-lg">Simpan</button>
            </div>
          </div>
        </div>
      )}

      {showNewProjectModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-surface rounded-xl p-6 w-full max-w-md">
            <h2 className="font-display text-xl font-bold mb-4">Tambah Proyek</h2>
            <div className="space-y-3">
              <input type="text" placeholder="Kode *" value={newProject.code} onChange={e => setNewProject({...newProject, code: e.target.value.toUpperCase()})} className="w-full px-4 py-2 border rounded-lg" />
              <input type="text" placeholder="Nama *" value={newProject.name} onChange={e => setNewProject({...newProject, name: e.target.value})} className="w-full px-4 py-2 border rounded-lg" />
              <input type="number" placeholder="Anggaran" value={newProject.budget || ''} onChange={e => setNewProject({...newProject, budget: parseInt(e.target.value) || 0})} className="w-full px-4 py-2 border rounded-lg" />
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button onClick={() => setShowNewProjectModal(false)} className="px-4 py-2 border rounded-lg">Batal</button>
              <button onClick={handleCreateProject} className="px-4 py-2 bg-accent text-white rounded-lg">Simpan</button>
            </div>
          </div>
        </div>
      )}

      {showDetailModal && selectedInvoice && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-surface rounded-xl p-6 w-full max-w-lg max-h-[80vh] overflow-auto">
            <div className="flex justify-between items-center">
              <h2 className="font-display text-xl font-bold">Detail Invoice</h2>
              <button onClick={() => setShowDetailModal(false)} className="text-text-muted hover:text-text">✕</button>
            </div>
            <div className="space-y-2 mt-4">
              <p><strong>No:</strong> {selectedInvoice.invoice_number}</p>
              <p><strong>Customer:</strong> {selectedInvoice.customer_name}</p>
              <p><strong>Tanggal:</strong> {selectedInvoice.invoice_date}</p>
              <p><strong>Jatuh Tempo:</strong> {selectedInvoice.due_date}</p>
              <p><strong>Total:</strong> {formatCurrency(selectedInvoice.total)}</p>
              <p><strong>Sudah Dibayar:</strong> {formatCurrency(selectedInvoice.paid_amount || 0)}</p>
              <p><strong>Sisa:</strong> {formatCurrency(selectedInvoice.total - (selectedInvoice.paid_amount || 0))}</p>
              <p><strong>Status:</strong> {getStatusLabel(selectedInvoice.status)}</p>
              <p><strong>Template:</strong> {getTemplateLabel(selectedInvoice.template || 'general')}</p>
              {selectedInvoice.include_ppn && <p><strong>PPN:</strong> {formatCurrency(selectedInvoice.ppn_amount || 0)}</p>}
              {selectedInvoice.bank_account_id && (
                <p><strong>Rekening:</strong> {bankAccounts.find(b => b.id === selectedInvoice.bank_account_id)?.name || '-'}</p>
              )}
            </div>

            <div className="mt-4 pt-4 border-t border-border">
              <p className="text-sm font-medium text-text mb-2">📋 Items</p>
              {invoiceItems.length === 0 ? (
                <p className="text-sm text-text-muted">Tidak ada item</p>
              ) : (
                <div className="space-y-2">
                  {invoiceItems.map((item, idx) => (
                    <div key={idx} className="bg-background p-2 rounded-lg text-sm">
                      <p className="font-medium">{item.description || '-'}</p>
                      <div className="flex justify-between text-text-muted text-xs">
                        <span>Qty: {item.quantity || 1}</span>
                        <span>Harga: {formatCurrency(item.unit_price || 0)}</span>
                        {item.discount > 0 && <span>Diskon: {formatCurrency(item.discount)}</span>}
                        <span className="font-semibold text-text">Total: {formatCurrency(item.amount || 0)}</span>
                      </div>
                      {item.meta && Object.keys(item.meta).length > 0 && (
                        <div className="text-xs text-text-muted mt-1">
                          {Object.entries(item.meta).map(([key, val]) => (
                            val && <span key={key} className="mr-2">{key}: {String(val)}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-4 pt-4 border-t border-border">
              <p className="text-sm font-medium text-text mb-2">📎 Dokumen Terkait</p>
              <button
                onClick={() => navigate(`/documents?ref=invoice&id=${selectedInvoice.id}`)}
                className="text-sm text-blue-600 hover:underline flex items-center gap-1"
              >
                <FileText className="w-4 h-4" />
                Lihat dokumen untuk invoice ini
              </button>
            </div>
            <div className="flex justify-end mt-6">
              <button onClick={() => openDownloadModal(selectedInvoice, 'invoice')} className="px-4 py-2 bg-accent text-white rounded-lg">Download PDF</button>
            </div>
          </div>
        </div>
      )}

      {showDownloadModal && downloadInvoice && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-surface rounded-xl p-6 w-full max-w-md">
            <div className="flex justify-between items-center mb-4">
              <h2 className="font-display text-xl font-bold">
                {downloadType === 'invoice' ? 'Download Invoice' : 'Cetak Kwitansi'}
              </h2>
              <button 
                onClick={() => setShowDownloadModal(false)} 
                className="text-text-muted hover:text-text"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <p className="text-sm text-text-muted">Invoice</p>
                <p className="font-semibold">{downloadInvoice.invoice_number}</p>
              </div>
              <div>
                <p className="text-sm text-text-muted">Customer</p>
                <p className="font-semibold">{downloadInvoice.customer_name}</p>
              </div>
              <div>
                <p className="text-sm text-text-muted">Rekening</p>
                <p className="font-semibold">
                  {bankAccounts.find(b => b.id === downloadInvoice.bank_account_id)?.name || 'Default'}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="showSignature"
                  checked={showSignature}
                  onChange={(e) => setShowSignature(e.target.checked)}
                  className="w-4 h-4"
                />
                <label htmlFor="showSignature" className="text-sm font-medium">
                  Tampilkan Tanda Tangan
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button 
                onClick={() => setShowDownloadModal(false)} 
                className="px-4 py-2 border border-border rounded-lg hover:bg-background"
              >
                Batal
              </button>
              <button 
                onClick={handleGenerateDownload} 
                className="px-4 py-2 bg-accent text-white rounded-lg hover:bg-accent-hover"
              >
                {downloadType === 'invoice' ? 'Download PDF' : 'Cetak Kwitansi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showAgingModal && (
        <AgingModal
          isOpen={showAgingModal}
          onClose={() => setShowAgingModal(false)}
          title="Aging Report - Piutang Usaha (AR)"
          data={getAgingData()}
          type="AR"
        />
      )}
    </div>
  );
}
