/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function(knex) {
  // 1. Create order_items table
  await knex.schema.createTable('order_items', function(table) {
    table.increments('id').primary();
    table.string('order_id', 50).notNullable().references('id').inTable('orders').onDelete('CASCADE');
    table.string('produk_id', 50).notNullable().references('id').inTable('produk').onDelete('CASCADE');
    table.integer('jumlah').notNullable();
    table.timestamp('created_at').defaultTo(knex.fn.now());
  });

  // 2. Migrate existing data from orders to order_items
  const existingOrders = await knex('orders').select('id', 'produk_id', 'jumlah');
  if (existingOrders.length > 0) {
    const orderItems = existingOrders.map(order => ({
      order_id: order.id,
      produk_id: order.produk_id,
      jumlah: order.jumlah
    }));
    await knex('order_items').insert(orderItems);
  }

  // 3. Drop columns from orders
  await knex.schema.alterTable('orders', function(table) {
    table.dropForeign('produk_id');
    table.dropColumn('produk_id');
    table.dropColumn('jumlah');
  });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function(knex) {
  // 1. Add columns back to orders
  await knex.schema.alterTable('orders', function(table) {
    table.string('produk_id', 50).references('id').inTable('produk');
    table.integer('jumlah');
  });

  // 2. Restore data (best effort: take the first item of each order)
  const orderItems = await knex('order_items').select('*');
  for (const item of orderItems) {
    // Only update if not already set (this prevents overwriting if there are multiple items)
    await knex('orders').where('id', item.order_id).whereNull('produk_id').update({
      produk_id: item.produk_id,
      jumlah: item.jumlah
    });
  }

  // 3. Drop order_items table
  await knex.schema.dropTableIfExists('order_items');
};
