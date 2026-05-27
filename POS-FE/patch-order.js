const fs = require('fs');

const patchFile = (filePath) => {
  let content = fs.readFileSync(filePath, 'utf-8');
  
  // 1. Inject API import
  content = content.replace("import { useRouter } from 'vue-router'", "import { useRouter } from 'vue-router'\nimport api from '../api'\nimport { onMounted } from 'vue'");

  // 2. Remove parseStoredOrders and initial orders setup
  content = content.replace(/const parseStoredOrders = \(\) => \{[\s\S]*?const parsedStoredNext = Number\(localStorage\.getItem\(nextOrderStorageKey\)\)/, '');
  content = content.replace(/const orders = ref\(storedOrders\)/, 'const orders = ref([])');
  content = content.replace(/const nextOrderNumber = ref\([\s\S]*?\)/, "const nextOrderNumber = ref(1)");

  // 3. Remove hardcoded menuOptions
  content = content.replace(/const menuOptions = ref\(\[[\s\S]*?\]\)/, 'const menuOptions = ref([])');

  // 4. Add fetch functions
  const fetchFunctions = `
const fetchProducts = async () => {
  try {
    const res = await api.get('/produk')
    menuOptions.value = res.data.data.map(p => ({
      id: p.id,
      name: p.nama_produk,
      type: p.jenis_produk,
      price: p.harga_produk,
      image: p.foto_produk ? \`http://localhost:3000/uploads/\${p.foto_produk}\` : ''
    }))
  } catch(e) { console.error(e) }
}

const fetchOrders = async () => {
  try {
    const res = await api.get('/orders')
    orders.value = res.data.data.map(o => ({
      id: o.id,
      customer: o.nama_pelanggan,
      menu: \`\${o.nama_produk} x\${o.jumlah}\`,
      qty: o.jumlah,
      items: [{ name: o.nama_produk, qty: o.jumlah, price: Math.round(o.total_harga / o.jumlah) }],
      totalAmount: o.total_harga,
      status: o.status_pesanan === 'Proses' ? 'Diproses' : o.status_pesanan,
      time: new Date(o.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      date: new Date(o.created_at).toISOString().slice(0, 10),
      timeline: []
    }))
  } catch(e) { console.error(e) }
}

onMounted(() => {
  fetchProducts().then(() => fetchOrders())
})
`;
  content = content.replace("const customerOrderNumber = ref('')", fetchFunctions + "\nconst customerOrderNumber = ref('')");

  // 5. Remove watches for localStorage
  content = content.replace(/watch\(\s*orders,\s*\([\s\S]*?\{ deep: true \},\s*\)/, '');
  content = content.replace(/watch\(\s*nextOrderNumber,\s*\([\s\S]*?\}\)/, '');

  // 6. Rewrite saveOrder
  const newSaveOrder = `
const saveOrder = async () => {
  const customerVal = form.customer.trim()
  const orderItems = selectedMenuItems.value.map((item) => ({ ...item }))
  formError.value = ''

  if (!customerVal || !orderItems.length) {
    formError.value = 'Isi customer dan pilih minimal 1 menu.'
    return
  }

  const totalAmount = estimatedTotal.value
  const totalQty = estimatedTotalQty.value
  
  // Ambil produk pertama saja karena backend hanya dukung 1 produk per order
  const firstItem = orderItems[0]
  const product = menuOptions.value.find(p => normalizeName(p.name) === normalizeName(firstItem.name))
  if (!product) {
    formError.value = 'Produk tidak valid.'
    return
  }

  try {
    if (formMode.value === 'create') {
      await api.post('/orders', {
        nama_pelanggan: customerVal,
        produk_id: product.id,
        jumlah: totalQty,
        total_harga: totalAmount
      })
      if (isCustomer.value) {
        resetForm()
      } else {
        openCreateForm()
      }
    } else {
      if (!isAdmin.value) return
      await api.put(\`/orders/\${editingOrderId.value}\`, {
        nama_pelanggan: customerVal,
        produk_id: product.id,
        jumlah: totalQty,
        total_harga: totalAmount
      })
      openCreateForm()
    }
    await fetchOrders()
  } catch (err) {
    formError.value = 'Gagal menyimpan order.'
  }
}
`;
  content = content.replace(/const saveOrder = \(\) => \{[\s\S]*?openCreateForm\(\)\n\}/, newSaveOrder.trim());

  // 7. Rewrite deleteOrder, cancelOrder, advanceOrderStatus
  content = content.replace(/const deleteOrder = \(orderId\) => \{[\s\S]*?openCreateForm\(\)\n  \}\n\}/, `
const deleteOrder = async (orderId) => {
  if (!isAdmin.value) return
  if (!window.confirm(\`Hapus order \${orderId}?\`)) return
  try {
    await api.delete(\`/orders/\${orderId}\`)
    if (editingOrderId.value === orderId) openCreateForm()
    await fetchOrders()
  } catch(e) {}
}
  `.trim());

  content = content.replace(/const advanceOrderStatus = \(orderId\) => \{[\s\S]*?\}\)\n\}/, `
const advanceOrderStatus = async (orderId) => {
  if (!isAdmin.value) return
  const order = orders.value.find(o => o.id === orderId)
  if (!order) return
  const statusFlow = { Diproses: 'Dikirim', Dikirim: 'Selesai' }
  const nextStatus = statusFlow[order.status]
  if (!nextStatus) return
  try {
    const product = menuOptions.value.find(p => normalizeName(p.name) === normalizeName(order.items[0].name))
    await api.put(\`/orders/\${orderId}\`, {
      nama_pelanggan: order.customer,
      produk_id: product ? product.id : null,
      jumlah: order.qty,
      total_harga: order.totalAmount,
      status_pesanan: nextStatus
    })
    await fetchOrders()
  } catch(e) {}
}
  `.trim());

  content = content.replace(/const cancelOrder = \(orderId\) => \{[\s\S]*?\}\)\n\}/, `
const cancelOrder = async (orderId) => {
  if (!isAdmin.value) return
  const order = orders.value.find(o => o.id === orderId)
  if (!order || order.status === 'Selesai' || order.status === 'Dibatalkan') return
  try {
    const product = menuOptions.value.find(p => normalizeName(p.name) === normalizeName(order.items[0].name))
    await api.put(\`/orders/\${orderId}\`, {
      nama_pelanggan: order.customer,
      produk_id: product ? product.id : null,
      jumlah: order.qty,
      total_harga: order.totalAmount,
      status_pesanan: 'Dibatalkan'
    })
    await fetchOrders()
  } catch(e) {}
}
  `.trim());

  // 8. Rewrite createProduct
  content = content.replace(/const createProduct = \(\) => \{[\s\S]*?resetProductForm\(\)\n\}/, `
const createProduct = async () => {
  if (!isAdmin.value) return
  const name = productForm.name.trim()
  const type = productForm.type
  const price = Number(productForm.price)
  const image = productForm.image
  
  if (!name || !productTypes.includes(type) || price < 1000) {
    productFormError.value = 'Data produk tidak valid.'
    return
  }

  try {
    const formData = new FormData()
    formData.append('nama_produk', name)
    formData.append('jenis_produk', type)
    formData.append('harga_produk', price)
    
    // Convert data url to file for upload if present
    if (image && image.startsWith('data:')) {
      const res = await fetch(image)
      const blob = await res.blob()
      formData.append('foto_produk', blob, 'image.jpg')
    }

    await api.post('/produk', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
    await fetchProducts()
    resetProductForm()
  } catch(e) {
    productFormError.value = 'Gagal menambah produk'
  }
}
  `.trim());

  fs.writeFileSync(filePath, content);
  console.log('Patched', filePath);
}

patchFile('/home/axxdin/Documents/testing full stack/POS-FE/src/views/OrderAdmin.vue');
patchFile('/home/axxdin/Documents/testing full stack/POS-FE/src/views/OrderCustomer.vue');
